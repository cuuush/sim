# RF sampler experiment

The browser continues to use `web/rf.mjs`. The SIMD prototype cut CPU time for some traces, but daytime pair tracing was slightly slower in our run. It also required a second copy of the festival grids. There is no Wasm runtime dependency or generated binary in the site.

## Reproduce

Run from the repository root with Node 24 and Zig 0.13.0 on your path. Set `ZIG` to an absolute path to the compiler if needed.

```sh
sh scripts/wasm/run.sh --quick
sh scripts/wasm/run.sh
```

The script builds `trace.c` in a temporary directory. The full run generates the two default festival scenes with 50,000 attendees, 500 wearers and five masts. It evaluates every unordered pair and the 210 × 210 map field from node 0. The quick run samples every twentieth wearer row, all mast rows and every tenth map row.

C runs two adjacent profile samples per SIMD vector. It keeps the same terrain and roof horizons, integration order, grid values and double precision as the JavaScript path. The adapter uses the existing JS functions for trigonometry and radio loss calculations. The benchmark fails on any differing Float64 path loss before shadow or conversion to cached Float32 values. It also checks selected forest, crowd, vehicle and body terms, coincident terminals and both directions of a diagonal across the site. Agreement tests implementation consistency only. Field calibration is a separate question.

## One full run

Node 24.22.3 on a shared x64 Linux host. Seed 42 and crowd seed 2025. All 342,720 path loss comparisons matched exactly.

| Workload | Rays | JS CPU ms | SIMD CPU ms | JS / SIMD |
| --- | ---: | ---: | ---: | ---: |
| Night pairs | 127,260 | 6,786 | 4,795 | 1.42× |
| Night map | 44,100 | 4,914 | 3,817 | 1.29× |
| Day pairs | 127,260 | 12,601 | 12,895 | 0.98× |
| Day map | 44,100 | 5,826 | 5,095 | 1.14× |

The harness alternates order by block after warmup and times the calling thread. These are uncached ray costs. They exclude grid preparation, cache reuse, destination selection, packet simulation, rendering, Wasm startup and grid copying. Host contention and CPU architecture can change the ratios. This run cannot predict phone performance.

The 2,981-byte module uses 19,857,408 bytes of linear memory, mostly raster storage. A future worker could use typed views into that memory for its primary ground, canopy and parking grids. Movement snapshots still need independent crowd grids. Recheck elapsed time and peak memory on phones before adopting that change.
