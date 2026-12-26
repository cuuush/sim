// Appended to the pinned EF27 sources by check_ef27_queue.py --gate.
// Match gate_queue_trace.mjs admissions, victims and service order by copy.
int main() {
    unsigned size, op, index, tag, id, wave, limit, priority, opaque;
    unsigned offered=0, unreadable=0, rejected=0, evicted=0, removed=0, sent=0;
    assert(scanf("%u", &size)==1 && size>0);
    std::vector<NextHopRouter> radios(size);
    for (;;) {
        assert(scanf("%u", &op)==1);
        if (!op) break;
        assert(scanf("%u%u", &index, &tag)==2 && index<size && tag);
        auto &radio=radios[index];
        if (op==1) {
            int result;
            assert(scanf("%u%u%u%u%u%d", &id, &wave, &limit, &priority, &opaque, &result)==6);
            ++offered;
            assert(offered==tag);
            Packet p;
            p.id=id;
            p.tag=tag;
            p.from=wave ? 1 : us;
            packetPool.released=0;
            bool accepted;
            if (opaque) {
                // Feed an eligible incoming frame to the real opaque handler.
                // Synthetic packet IDs are unique even across senders.
                ++unreadable;
                assert(wave>0 && wave<=limit);
                p.hop_start=limit;
                p.hop_limit=limit-wave+1;
                if (opaque==2) {p.to=3; p.channel=0; p.want_ack=true;}
                unsigned before=radio.offered;
                accepted=radio.relayOpaquePacket(&p);
                assert(radio.offered==before+1 && radio.lastPriority==priority);
            } else {
                // Readable and locally generated packets enter with the
                // simulation's supplied priorities and cancellation policy.
                p.priority=priority;
                auto *copy=packetPool.allocCopy(p);
                accepted=radio.tx.enqueue(copy);
                if (!accepted) packetPool.release(copy);
            }
            assert(accepted==(result>=0));
            assert(packetPool.released==(accepted ? unsigned(result) : tag));
            rejected+=result<0;
            evicted+=result>0;
        } else {
            Packet *copy;
            if (op==2) {
                ++removed;
                assert(scanf("%u%u", &id, &wave)==2);
                copy=radio.tx.remove(wave ? 1 : us, id);
            } else {
                ++sent;
                assert(op==3);
                copy=radio.tx.dequeue();
            }
            assert(copy && copy->tag==tag);
            packetPool.release(copy);
        }
    }
    unsigned pending=0;
    for (auto &radio:radios) pending+=MAX_TX_QUEUE-radio.tx.getFree();
    assert(scanf("%u", &tag)==1 && tag==offered && offered>0);
    assert(offered==rejected+evicted+removed+sent+pending);
    printf("PASS %u radios, %u offers (%u opaque), %u rejected, %u evicted, "
           "%u removed, %u transmitted, %u still queued across all traffic\n",
           size, offered, unreadable, rejected, evicted, removed, sent, pending);
}
