package app.adswatter;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** Reads and writes the few kinds of network packets that a DNS question needs. No Android here, so a plain computer can test it. */
final class Dns {
    /** One question that an app asked: which address belongs to this name? */
    static final class Query {
        byte[] from, to; int fromPort, toPort; byte[] message; String host; int type; int questionEnd;
    }
    static final int A = 1, AAAA = 28;

    /** Null when the packet isn't a DNS question over IPv4 and UDP. */
    static Query read(byte[] p, int length) {
        if (length < 28 || (p[0] >> 4 & 15) != 4 || p[9] != 17) return null;
        int head = (p[0] & 15) * 4;
        if (head < 20 || length < head + 20 || (u16(p, 6) & 0x3fff) != 0) return null; // no pieces of a bigger packet
        int size = u16(p, head + 4) - 8;
        if (u16(p, head + 2) != 53 || size < 12 || head + 8 + size > length) return null;
        Query q = new Query();
        q.from = java.util.Arrays.copyOfRange(p, 12, 16); q.to = java.util.Arrays.copyOfRange(p, 16, 20);
        q.fromPort = u16(p, head); q.toPort = 53;
        q.message = java.util.Arrays.copyOfRange(p, head + 8, head + 8 + size);
        byte[] m = q.message;
        if ((m[2] & 0x80) != 0 || u16(m, 4) != 1) return null;
        StringBuilder name = new StringBuilder();
        int at = 12;
        while (true) {
            if (at >= m.length) return null;
            int n = m[at++] & 255;
            if (n == 0) break;
            if (n > 63 || at + n > m.length) return null;
            if (name.length() > 0) name.append('.');
            name.append(new String(m, at, n, StandardCharsets.ISO_8859_1));
            at += n;
        }
        if (at + 4 > m.length) return null;
        q.type = u16(m, at); q.questionEnd = at + 4;
        q.host = name.toString().toLowerCase(java.util.Locale.ROOT);
        return q;
    }

    /** "This name has no real address": the app gives up at once instead of waiting. */
    static byte[] blocked(Query q) {
        int size = q.type == A ? 4 : q.type == AAAA ? 16 : 0;
        ByteBuffer b = ByteBuffer.allocate(q.questionEnd + (size == 0 ? 0 : 12 + size));
        head(b, q, 0, size == 0 ? 0 : 1);
        if (size > 0) b.putShort((short) 0xc00c).putShort((short) q.type).putShort((short) 1).putInt(60).putShort((short) size).put(new byte[size]);
        return b.array();
    }

    /** An answer without content: 2 is "something went wrong", 3 is "no such name". */
    static byte[] error(Query q, int code) {
        ByteBuffer b = ByteBuffer.allocate(q.questionEnd);
        head(b, q, code, 0);
        return b.array();
    }

    private static void head(ByteBuffer b, Query q, int code, int answers) {
        b.put(q.message, 0, q.questionEnd);
        b.put(2, (byte) (0x80 | q.message[2] & 0x79)).put(3, (byte) (0x80 | code));
        b.putShort(4, (short) 1).putShort(6, (short) answers).putShort(8, (short) 0).putShort(10, (short) 0);
    }

    /** Wraps an answer in a packet that goes back to the app that asked. */
    static byte[] packet(Query q, byte[] answer) {
        answer[0] = q.message[0]; answer[1] = q.message[1];
        int total = 28 + answer.length;
        ByteBuffer b = ByteBuffer.allocate(total);
        b.put((byte) 0x45).put((byte) 0).putShort((short) total).putInt(0x4000).put((byte) 64).put((byte) 17).putShort((short) 0).put(q.to).put(q.from);
        b.putShort(10, (short) ~sum(b.array(), 0, 20, 0));
        b.putShort((short) q.toPort).putShort((short) q.fromPort).putShort((short) (8 + answer.length)).putShort((short) 0).put(answer);
        int check = ~sum(b.array(), 20, total - 20, sum(b.array(), 12, 8, 17 + 8 + answer.length)) & 0xffff;
        b.putShort(26, (short) (check == 0 ? 0xffff : check));
        return b.array();
    }

    /** For anything else that is sent here over TCP, such as encrypted DNS: a clear no, so the app doesn't wait. */
    static byte[] refuse(byte[] p, int length) {
        if (length < 40 || (p[0] >> 4 & 15) != 4 || p[9] != 6) return null;
        int head = (p[0] & 15) * 4;
        if (length < head + 20 || (p[head + 13] & 4) != 0) return null;
        int flags = p[head + 13];
        int data = Math.min(u16(p, 2), length) - head - (p[head + 12] >> 4 & 15) * 4;
        int ack = ByteBuffer.wrap(p).getInt(head + 4) + data + ((flags & 2) != 0 ? 1 : 0) + ((flags & 1) != 0 ? 1 : 0);
        ByteBuffer b = ByteBuffer.allocate(40);
        b.put((byte) 0x45).put((byte) 0).putShort((short) 40).putInt(0x4000).put((byte) 64).put((byte) 6).putShort((short) 0).put(p, 16, 4).put(p, 12, 4);
        b.putShort(10, (short) ~sum(b.array(), 0, 20, 0));
        boolean had = (flags & 16) != 0;
        b.put(p, head + 2, 2).put(p, head, 2).putInt(had ? ByteBuffer.wrap(p).getInt(head + 8) : 0).putInt(had ? 0 : ack);
        b.put((byte) 0x50).put((byte) (had ? 4 : 20)).putInt(0).putShort((short) 0);
        b.putShort(36, (short) ~sum(b.array(), 20, 20, sum(b.array(), 12, 8, 6 + 20)));
        return b.array();
    }

    private static int u16(byte[] b, int at) { return (b[at] & 255) << 8 | b[at + 1] & 255; }
    static int sum(byte[] b, int at, int length, int start) {
        long s = start;
        for (int i = 0; i < length; i++) s += (i & 1) == 0 ? (b[at + i] & 255) << 8 : b[at + i] & 255;
        while (s >> 16 != 0) s = (s & 0xffff) + (s >> 16);
        return (int) s;
    }
}
