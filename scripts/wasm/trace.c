// Offline SIMD experiment for the two inner loops of web/rf.mjs pathLoss.
// Inputs are validated, in-bounds festival coordinates and unmodified rasters.
// The JS adapter keeps trigonometry, dB conversion and equipment gains.
#include <wasm_simd128.h>

enum { W = 840, LOW = 60, CELLS = W * W };
float ground[CELLS], density[CELLS];
unsigned char canopy[4 * CELLS], cars[16 * CELLS];
double result[8];

typedef double Pair __attribute__((vector_size(16)));
typedef int Ints __attribute__((vector_size(16)));

static inline double high(double a, double b) { return a > b ? a : b; }
static inline double low(double a, double b) { return a < b ? a : b; }
static inline double max_pair(Pair p) { return high(p[0], p[1]); }

static inline int kernel(int axis, int centre) {
    static const int regular[] = {1, 4, 6, 4, 1}, edge[] = {11, 5, 1};
    int off = axis - centre, dist = off < 0 ? -off : off;
    if (dist > 2) return 0;
    return axis == 0 || axis == W - 1 ? edge[dist] : regular[off + 2];
}

static inline double contribution(int cell, int owner) {
    return (kernel(cell % W, owner % W) * kernel(cell / W, owner / W)) / (9.0 * 256);
}

__attribute__((export_name("trace")))
void trace(double ax, double ay, double dx, double dy, double za, double zb,
           double d, double curvature, double wave, int steps, int parking,
           int ownerA, int ownerB) {
    const double step = d / steps, root2 = 1.4142135623730951;
    double wood = 0, people = 0, left = 0, right = 0, metalL = 0, metalR = 0;
    Pair v = {-__builtin_inf(), -__builtin_inf()}, carV = v;

    for (int pass = 0; pass < 2; pass++) {
        if (pass && !left) break;
        int trees = 0;
        people = 0;
        for (int i = 0; i < steps; i += 2) {
            // Duplicate an odd last sample for maxima, omit it from sums.
            Pair u = (Pair){i + 0.5, i + 1 < steps ? i + 1.5 : i + 0.5} / (double)steps;
            Pair q = 1.0 - u;
            Pair x = ax + dx * u - (double)LOW, y = ay + dy * u - (double)LOW;
            Ints px = (Ints)wasm_i32x4_trunc_sat_f64x2_zero((v128_t)(x * 2.0));
            Ints py = (Ints)wasm_i32x4_trunc_sat_f64x2_zero((v128_t)(y * 2.0));
            int a = (py[0] >> 2) * W + (px[0] >> 2);
            int b = (py[1] >> 2) * W + (px[1] >> 2);
            Pair earth = (Pair){ground[a], ground[b]} + curvature * u * q;
            Pair h = za + (zb - za) * u - earth;

            if (!pass) {
                if (wasm_v128_any_true((v128_t)(h < 0.0))) {
                    left = high(left, max_pair(-h / u));
                    right = high(right, max_pair(-h / q));
                }
                Pair rad;
                if (!left) {
                    rad = (Pair)wasm_f64x2_sqrt((v128_t)(wave * d * u * q));
                    v = (Pair)wasm_f64x2_pmax((v128_t)v, (v128_t)(-root2 * h / rad));
                }
                if (parking) {
                    int ca = cars[py[0] * 4 * W + px[0]];
                    int cb = cars[py[1] * 4 * W + px[1]];
                    if (ca || cb) {
                        // With no car, a lane duplicates a terrain constraint.
                        // The caller uses the greater of the two obstructions.
                        Pair above = (Pair){ca * 0.1, cb * 0.1} - h;
                        if (wasm_v128_any_true((v128_t)(above > 0.0))) {
                            metalL = high(metalL, max_pair(above / u));
                            metalR = high(metalR, max_pair(above / q));
                        } else if (!left) {
                            carV = (Pair)wasm_f64x2_pmax((v128_t)carV, (v128_t)(root2 * above / rad));
                        }
                    }
                }
                if (left) continue;
            } else {
                h += (Pair)wasm_f64x2_pmin((v128_t)(left * u), (v128_t)(right * q));
            }

            int ta = canopy[(py[0] >> 1) * 2 * W + (px[0] >> 1)];
            int tb = canopy[(py[1] >> 1) * 2 * W + (px[1] >> 1)];
            trees += ta && h[0] < ta;
            trees += tb && h[1] < tb && i + 1 < steps;
            if (wasm_v128_any_true((v128_t)(h < 2.05))) {
                // Preserve scalar summation order and exclude a carrier once.
                #pragma unroll 2
                for (int j = 0; j < 2; j++) {
                    if (h[j] >= 2.05 || (j && i + 1 == steps)) continue;
                    int cell = j ? b : a;
                    double rho = density[cell];
                    if (!rho) continue;
                    if (ownerA >= 0 && u[j] * d < 13) rho -= contribution(cell, ownerA);
                    if (ownerB >= 0 && q[j] * d < 13) rho -= contribution(cell, ownerB);
                    people += high(0, rho) * step * low(1, (2.05 - h[j]) / 0.6);
                }
            }
        }
        // Multiplication by the count would change JS rounding.
        if (pass || !left) while (trees--) wood += step;
    }
    result[0] = wood;
    result[1] = people;
    result[2] = max_pair(v);
    result[3] = max_pair(carV);
    result[4] = left;
    result[5] = right;
    result[6] = high(left, metalL);
    result[7] = high(right, metalR);
}
