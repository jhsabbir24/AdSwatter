package app.adswatter;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collection;

/** A big set of site names, kept as one number per name so that 200,000 of them take less than 2 MB. */
final class Hosts {
    private long[] all = new long[1024];
    private int size;

    void add(String host) { if (size == all.length) all = Arrays.copyOf(all, size * 2); all[size++] = number(host, 0); }
    Hosts add(Collection<String> hosts) { for (String h : hosts) add(h); return this; }
    /** Call this once after the last add. */
    Hosts done() { all = Arrays.copyOf(all, size); Arrays.sort(all); return this; }
    int size() { return size; }

    /** True when the name, or any parent of it, is in the set. */
    boolean has(String host) {
        for (int at = 0; at >= 0 && size > 0; ) {
            if (Arrays.binarySearch(all, number(host, at)) >= 0) return true;
            int dot = host.indexOf('.', at);
            at = dot < 0 ? -1 : dot + 1;
        }
        return false;
    }

    private static long number(String s, int from) {
        long h = 0xcbf29ce484222325L;
        for (int i = from; i < s.length(); i++) { h ^= s.charAt(i); h *= 0x100000001b3L; }
        h ^= h >>> 32; h *= 0xd6e8feb86659fd93L; return h ^ h >>> 32;
    }

    /** Reads the rules of a filter list that name a whole site. The rest needs a browser and is left out. */
    static void rules(BufferedReader in, Hosts block, Hosts allow) throws IOException {
        for (String line; (line = in.readLine()) != null; ) rule(line.trim(), block, allow);
    }
    static void rule(String line, Hosts block, Hosts allow) {
        boolean ok = line.startsWith("@@");
        int from = ok ? 4 : 2;
        if (!line.startsWith("||", from - 2)) return;
        int end = line.indexOf('^', from);
        if (end < 0 || !isName(line, from, end)) return;
        String rest = line.substring(end + 1);
        if (!(rest.isEmpty() || rest.equals("|") || rest.equals("$important") || rest.equals("$third-party") || rest.equals("$3p"))) return;
        Hosts to = ok ? allow : block;
        if (to != null) to.add(line.substring(from, end));
    }
    static void hosts(BufferedReader in, Hosts to) throws IOException {
        for (String line; (line = in.readLine()) != null; ) {
            int hash = line.indexOf('#');
            String[] parts = (hash < 0 ? line : line.substring(0, hash)).trim().toLowerCase(java.util.Locale.ROOT).split("\\s+");
            String h = parts[parts.length > 1 ? 1 : 0];
            if (h.indexOf('.') > 0 && !h.matches("[\\d.]+")) to.add(h);
        }
    }
    private static boolean isName(String s, int from, int to) {
        if (to - from < 3) return false;
        boolean dot = false;
        for (int i = from; i < to; i++) {
            char c = s.charAt(i);
            if (c == '.') { if (i == from || i == to - 1) return false; dot = true; }
            else if (!(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_')) return false;
        }
        return dot;
    }
    static BufferedReader open(File f) throws IOException { return new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8), 1 << 16); }
}
