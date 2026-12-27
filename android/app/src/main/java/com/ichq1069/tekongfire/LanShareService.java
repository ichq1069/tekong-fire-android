package com.ichq1069.tekongfire;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 局域网共享服务（与 PC 端 lan_share.py 协议兼容）：
 *  - HTTP 默认 48765：/api/ping、/api/shares、/api/share/{id}、/api/share/{id}/log、POST /api/share/{id}/update；
 *  - UDP 默认 48766：每 2 秒广播发现信标，同时监听同网段其它设备（PC / 安卓）的信标；
 *  - 额外提供 /export/{token}/{filename} 下载与首页下载页，用于「导出给局域网」。
 * 仅依赖标准 Java 与 org.json，可在 Android 与桌面 JVM 上运行（便于协议自测）。
 */
public class LanShareService {
    public static final String APP_TAG = "tekong-fire-investigate";
    public static final int DEFAULT_PORT = 48765;
    public static final int UDP_PORT = 48766;

    private static final int MAX_BODY = 64 * 1024 * 1024;
    private static final int MAX_HDR = 64 * 1024;
    private static final long PEER_TTL_MS = 12000L;

    public static class ExportEntry {
        public String token;
        public String filename;
        public String mime;
        public byte[] data;
        public long createdAt;
    }

    private static class HttpResult {
        int code;
        String body;
    }

    private final ShareStore store;
    private final String version;
    private final int basePort;
    private final int udpPort;
    private volatile String peerId;
    private volatile String peerName;

    private volatile boolean running = false;
    private volatile int port = 0;
    private volatile String lastError = "";

    private ServerSocket serverSocket;
    private DatagramSocket udpSocket;
    private Thread acceptThread;
    private Thread udpThread;
    private Thread beaconThread;
    private ExecutorService httpPool;

    private final Map<String, JSONObject> peers = new HashMap<>();
    private final Map<String, ExportEntry> exports = new LinkedHashMap<>();

    public LanShareService(ShareStore store, String version, String peerId, String peerName, int port, int udpPort) {
        this.store = store;
        this.version = version == null ? "" : version;
        this.peerId = peerId == null ? "" : peerId;
        this.peerName = peerName == null ? "" : peerName;
        this.basePort = port > 0 ? port : DEFAULT_PORT;
        this.udpPort = udpPort > 0 ? udpPort : UDP_PORT;
        this.port = this.basePort;
    }

    public boolean isRunning() { return running; }
    public int getPort() { return running ? port : basePort; }
    public int getUdpPort() { return udpPort; }
    public String getPeerId() { return peerId; }
    public String getPeerName() { return peerName; }
    public String getLastError() { return lastError; }

    public void setPeerName(String name) {
        String nm = name == null ? "" : name.trim();
        if (nm.length() > 40) nm = nm.substring(0, 40);
        if (nm.isEmpty()) return;
        this.peerName = nm;
        if (running) nudge();
    }

    /* ============================== 启动 / 停止 ============================== */

    public synchronized boolean start() {
        if (running) return true;
        lastError = "";
        ServerSocket ss = null;
        int bound = 0;
        Exception lastEx = null;
        for (int p = basePort; p < basePort + 12; p++) {
            try {
                ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress("0.0.0.0", p));
                bound = p;
                break;
            } catch (Exception e) {
                lastEx = e;
                try { if (ss != null) ss.close(); } catch (Exception ignore) {}
                ss = null;
            }
        }
        if (ss == null) {
            lastError = "局域网端口被占用：" + (lastEx == null ? "" : String.valueOf(lastEx.getMessage()));
            return false;
        }
        serverSocket = ss;
        port = bound;
        running = true;
        httpPool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "tk-lan-req");
            t.setDaemon(true);
            return t;
        });
        acceptThread = new Thread(this::acceptLoop, "tk-lan-http");
        acceptThread.setDaemon(true);
        acceptThread.start();

        DatagramSocket udp = null;
        try {
            udp = new DatagramSocket(null);
            udp.setReuseAddress(true);
            udp.setBroadcast(true);
            udp.bind(new InetSocketAddress(udpPort));
            udp.setSoTimeout(800);
        } catch (Exception e) {
            lastError = "UDP 发现端口不可用：" + e.getMessage() + "（HTTP 共享仍可使用）";
            try { if (udp != null) udp.close(); } catch (Exception ignore) {}
            udp = null;
        }
        udpSocket = udp;
        if (udp != null) {
            udpThread = new Thread(this::udpLoop, "tk-lan-udp");
            udpThread.setDaemon(true);
            udpThread.start();
        }
        beaconThread = new Thread(this::beaconLoop, "tk-lan-beacon");
        beaconThread.setDaemon(true);
        beaconThread.start();
        return true;
    }

    public synchronized void stop() {
        if (!running) return;
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignore) {}
        try { if (udpSocket != null) udpSocket.close(); } catch (Exception ignore) {}
        if (beaconThread != null) beaconThread.interrupt();
        if (udpThread != null) udpThread.interrupt();
        if (httpPool != null) httpPool.shutdownNow();
        serverSocket = null;
        udpSocket = null;
        beaconThread = null;
        udpThread = null;
        httpPool = null;
        synchronized (peers) {
            Iterator<Map.Entry<String, JSONObject>> it = peers.entrySet().iterator();
            while (it.hasNext()) {
                Map.Entry<String, JSONObject> e = it.next();
                if (!e.getValue().optBoolean("manual", false)) it.remove();
            }
        }
        lastError = "";
    }

    /* ============================== 状态 / 设备 ============================== */

    public JSONObject status() {
        JSONObject st = new JSONObject();
        try {
            if (running) nudge();
            st.put("ok", true);
            st.put("enabled", running);
            st.put("port", getPort());
            st.put("udpPort", udpPort);
            st.put("peerId", peerId);
            st.put("peerName", peerName);
            st.put("localIps", new JSONArray(localIps()));
            st.put("shares", running ? toJsonArray(store.sharedMeta()) : new JSONArray());
            st.put("peers", peersArray());
            st.put("error", lastError == null ? "" : lastError);
        } catch (Exception e) {
            try {
                st.put("ok", true);
                st.put("enabled", running);
                st.put("error", String.valueOf(e.getMessage()));
                st.put("peers", new JSONArray());
                st.put("shares", new JSONArray());
            } catch (Exception ignore) {}
        }
        return st;
    }

    public JSONArray peersArray() {
        JSONArray arr = new JSONArray();
        List<JSONObject> list = new ArrayList<>();
        synchronized (peers) {
            for (JSONObject p : peers.values()) {
                try { list.add(new JSONObject(p.toString())); } catch (Exception ignore) {}
            }
        }
        Collections.sort(list, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                int m = Boolean.compare(b.optBoolean("manual", false), a.optBoolean("manual", false));
                if (m != 0) return m;
                return a.optString("peerName", "").compareTo(b.optString("peerName", ""));
            }
        });
        for (JSONObject p : list) arr.put(p);
        return arr;
    }

    private JSONObject findPeer(String pid) {
        synchronized (peers) {
            JSONObject p = peers.get(pid);
            if (p == null) return null;
            try { return new JSONObject(p.toString()); } catch (Exception e) { return null; }
        }
    }

    public JSONObject removeManual(String pid) {
        JSONObject r = new JSONObject();
        try {
            boolean removed = false;
            synchronized (peers) {
                JSONObject p = peers.get(pid);
                if (p != null && p.optBoolean("manual", false)) { peers.remove(pid); removed = true; }
            }
            r.put("ok", true).put("removed", removed);
        } catch (Exception e) {
            try { r.put("ok", false).put("error", String.valueOf(e.getMessage())); } catch (Exception ignore) {}
        }
        return r;
    }

    private void expirePeersLocked() {
        long now = System.currentTimeMillis();
        Iterator<Map.Entry<String, JSONObject>> it = peers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, JSONObject> e = it.next();
            JSONObject p = e.getValue();
            if (p.optBoolean("manual", false)) continue;
            if (now - p.optLong("lastSeen", 0) > PEER_TTL_MS) it.remove();
        }
    }

    /* ============================== UDP 发现 ============================== */

    private JSONObject beaconPayload() {
        JSONObject o = new JSONObject();
        try {
            o.put("app", APP_TAG);
            o.put("v", version);
            o.put("peerId", peerId);
            o.put("peerName", peerName);
            o.put("port", getPort());
            o.put("shares", toJsonArray(store.sharedMeta()));
        } catch (Exception ignore) {}
        return o;
    }

    public void nudge() {
        if (!running) return;
        DatagramSocket sock = null;
        try {
            sock = new DatagramSocket();
            sock.setBroadcast(true);
            byte[] raw = beaconPayload().toString().getBytes(StandardCharsets.UTF_8);
            for (String a : broadcastAddrs()) {
                try {
                    sock.send(new DatagramPacket(raw, raw.length, InetAddress.getByName(a), udpPort));
                } catch (Exception ignore) {}
            }
        } catch (Exception ignore) {
        } finally {
            try { if (sock != null) sock.close(); } catch (Exception ignore) {}
        }
    }

    private void beaconLoop() {
        while (running) {
            try { nudge(); } catch (Exception ignore) {}
            try {
                Thread.sleep(2000L);
            } catch (InterruptedException e) {
                break;
            }
        }
    }

    private void udpLoop() {
        byte[] buf = new byte[65535];
        while (running) {
            DatagramSocket sock = udpSocket;
            if (sock == null) break;
            try {
                DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                sock.receive(pkt);
                String txt = new String(pkt.getData(), pkt.getOffset(), pkt.getLength(), StandardCharsets.UTF_8);
                JSONObject msg = new JSONObject(txt);
                if (!APP_TAG.equals(msg.optString("app", ""))) continue;
                String pid = msg.optString("peerId", "");
                if (pid.isEmpty() || pid.equals(peerId)) continue;
                String ip = pkt.getAddress() != null ? pkt.getAddress().getHostAddress() : "";
                JSONObject p = new JSONObject();
                p.put("peerId", pid);
                p.put("peerName", msg.optString("peerName", ip));
                p.put("ip", ip);
                p.put("port", msg.optInt("port", DEFAULT_PORT));
                p.put("version", msg.optString("v", ""));
                JSONArray shares = msg.optJSONArray("shares");
                p.put("shares", shares != null ? shares : new JSONArray());
                p.put("lastSeen", System.currentTimeMillis());
                p.put("manual", false);
                synchronized (peers) {
                    peers.put(pid, p);
                    expirePeersLocked();
                }
            } catch (SocketTimeoutException te) {
                synchronized (peers) { expirePeersLocked(); }
            } catch (Exception e) {
                if (!running) break;
                if (!(e instanceof SocketException)) {
                    // 单个畸形信标不影响监听
                }
            }
        }
    }

    public List<String> localIps() {
        List<String> ips = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            if (ifs != null) {
                while (ifs.hasMoreElements()) {
                    NetworkInterface nif = ifs.nextElement();
                    try {
                        if (nif.isLoopback() || !nif.isUp()) continue;
                    } catch (Exception ignore) {}
                    Enumeration<InetAddress> addrs = nif.getInetAddresses();
                    while (addrs.hasMoreElements()) {
                        InetAddress a = addrs.nextElement();
                        if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                            String ip = a.getHostAddress();
                            if (ip != null && !ip.startsWith("127.") && !ips.contains(ip)) ips.add(ip);
                        }
                    }
                }
            }
        } catch (Exception ignore) {}
        return ips;
    }

    private List<String> broadcastAddrs() {
        List<String> out = new ArrayList<>();
        out.add("255.255.255.255");
        for (String ip : localIps()) {
            String[] parts = ip.split("\\.");
            if (parts.length == 4) {
                String b = parts[0] + "." + parts[1] + "." + parts[2] + ".255";
                if (!out.contains(b)) out.add(b);
            }
        }
        return out;
    }

    /* ============================== 对外 HTTP 客户端（访问 PC 端共享） ============================== */

    private HttpResult httpGet(String url, int timeoutMs) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept", "application/json");
            return readResult(c);
        } finally {
            try { c.disconnect(); } catch (Exception ignore) {}
        }
    }

    private HttpResult httpPostJson(String url, JSONObject payload, int timeoutMs) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("Accept", "application/json");
            byte[] raw = payload.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(raw.length);
            OutputStream os = c.getOutputStream();
            os.write(raw);
            os.flush();
            os.close();
            return readResult(c);
        } finally {
            try { c.disconnect(); } catch (Exception ignore) {}
        }
    }

    private HttpResult readResult(HttpURLConnection c) throws Exception {
        int code = c.getResponseCode();
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        byte[] b = readAll(is, MAX_BODY);
        HttpResult r = new HttpResult();
        r.code = code;
        r.body = new String(b, StandardCharsets.UTF_8);
        return r;
    }

    public JSONObject probePeer(String addr) {
        JSONObject r = new JSONObject();
        try {
            String a = addr == null ? "" : addr.trim();
            if (a.isEmpty()) return err("请输入设备 IP 或 IP:端口");
            if (a.startsWith("http://")) a = a.substring(7);
            if (a.startsWith("https://")) a = a.substring(8);
            int slash = a.indexOf('/');
            if (slash >= 0) a = a.substring(0, slash);
            String host;
            int p = DEFAULT_PORT;
            int c = a.lastIndexOf(':');
            if (c > 0 && a.indexOf(':') == c) {
                host = a.substring(0, c).trim();
                try {
                    p = Integer.parseInt(a.substring(c + 1).trim());
                } catch (Exception e) {
                    return err("端口格式不正确");
                }
            } else {
                host = a.trim();
            }
            if (host.isEmpty()) return err("请输入设备 IP 或 IP:端口");
            if (p <= 0 || p > 65535) return err("端口超出范围");
            HttpResult ping = httpGet("http://" + host + ":" + p + "/api/ping", 4000);
            JSONObject pj;
            try { pj = new JSONObject(ping.body); } catch (Exception e) { return err("该地址未返回局域网服务信息"); }
            if (!pj.optBoolean("ok", false) || !APP_TAG.equals(pj.optString("app", ""))) {
                return err("该地址不是特控火调勘查通局域网服务");
            }
            String pid = pj.optString("peerId", "");
            if (pid.isEmpty()) pid = "manual_" + host + "_" + p;
            JSONArray shares = new JSONArray();
            try {
                HttpResult sh = httpGet("http://" + host + ":" + p + "/api/shares", 4000);
                JSONObject sj = new JSONObject(sh.body);
                JSONArray sa = sj.optJSONArray("shares");
                if (sa != null) shares = sa;
            } catch (Exception ignore) {}
            JSONObject peer = new JSONObject();
            peer.put("peerId", pid);
            peer.put("peerName", pj.optString("peerName", host));
            peer.put("ip", host);
            peer.put("port", p);
            peer.put("version", pj.optString("version", ""));
            peer.put("shares", shares);
            peer.put("lastSeen", System.currentTimeMillis());
            peer.put("manual", true);
            synchronized (peers) { peers.put(pid, peer); }
            r.put("ok", true);
            r.put("peer", new JSONObject(peer.toString()));
            return r;
        } catch (Exception e) {
            return err("连接失败：" + trimErr(e));
        }
    }

    public JSONObject fetchShare(String peerId, String shareId) {
        JSONObject p = findPeer(peerId);
        if (p == null) return err("未找到该局域网设备（可能已离线）");
        String url = "http://" + p.optString("ip") + ":" + p.optInt("port", DEFAULT_PORT) + "/api/share/" + urlEnc(shareId);
        try {
            HttpResult hr = httpGet(url, 10000);
            JSONObject data;
            try { data = new JSONObject(hr.body); } catch (Exception e) { return err("读取共享项目失败：HTTP " + hr.code); }
            if (data.optBoolean("ok", false)) {
                data.put("peerId", p.optString("peerId"));
                data.put("peerName", p.optString("peerName"));
                data.put("ip", p.optString("ip"));
            }
            return data;
        } catch (Exception e) {
            return err("读取共享项目失败：" + trimErr(e));
        }
    }

    public JSONObject fetchLog(String peerId, String shareId) {
        JSONObject p = findPeer(peerId);
        if (p == null) return err("未找到该局域网设备");
        String url = "http://" + p.optString("ip") + ":" + p.optInt("port", DEFAULT_PORT) + "/api/share/" + urlEnc(shareId) + "/log";
        try {
            HttpResult hr = httpGet(url, 10000);
            JSONObject data;
            try { data = new JSONObject(hr.body); } catch (Exception e) { return err("读取改动记录失败：HTTP " + hr.code); }
            return data;
        } catch (Exception e) {
            return err("读取改动记录失败：" + trimErr(e));
        }
    }

    public JSONObject pushShare(String peerId, String shareId, String text, Integer baseRev, String note) {
        JSONObject p = findPeer(peerId);
        if (p == null) return err("未找到该局域网设备（可能已离线）");
        String url = "http://" + p.optString("ip") + ":" + p.optInt("port", DEFAULT_PORT) + "/api/share/" + urlEnc(shareId) + "/update";
        try {
            JSONObject payload = new JSONObject();
            payload.put("text", text);
            payload.put("baseRev", baseRev == null ? JSONObject.NULL : baseRev);
            payload.put("clientId", this.peerId);
            payload.put("clientName", this.peerName);
            payload.put("note", note == null ? "" : note);
            HttpResult hr = httpPostJson(url, payload, 12000);
            try {
                return new JSONObject(hr.body);
            } catch (Exception e) {
                return err("HTTP " + hr.code);
            }
        } catch (Exception e) {
            return err("上传共享更新失败：" + trimErr(e));
        }
    }

    /* ============================== 导出给局域网（文件下载） ============================== */

    public String addExport(String filename, String mime, byte[] data) {
        ExportEntry e = new ExportEntry();
        e.token = ProjectModel.randomHex(8);
        e.filename = filename == null || filename.isEmpty() ? ("导出文件_" + ProjectModel.randomHex(3)) : filename;
        e.mime = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        e.data = data == null ? new byte[0] : data;
        e.createdAt = System.currentTimeMillis();
        synchronized (exports) {
            long cutoff = System.currentTimeMillis() - 24L * 3600L * 1000L;
            Iterator<Map.Entry<String, ExportEntry>> it = exports.entrySet().iterator();
            while (it.hasNext()) {
                ExportEntry old = it.next().getValue();
                if (old.createdAt < cutoff) it.remove();
            }
            while (exports.size() >= 100) {
                Iterator<String> kit = exports.keySet().iterator();
                if (!kit.hasNext()) break;
                exports.remove(kit.next());
            }
            exports.put(e.token, e);
        }
        return e.token;
    }

    public JSONArray exportUrls(String token, String filename) {
        JSONArray arr = new JSONArray();
        int p = getPort();
        List<String> ips = localIps();
        if (ips.isEmpty()) ips.add("127.0.0.1");
        for (String ip : ips) {
            JSONObject u = new JSONObject();
            try {
                u.put("ip", ip);
                u.put("url", "http://" + ip + ":" + p + "/export/" + token + "/" + urlEnc(filename));
                arr.put(u);
            } catch (Exception ignore) {}
        }
        return arr;
    }

    /* ============================== HTTP 服务端 ============================== */

    private void acceptLoop() {
        while (running) {
            try {
                ServerSocket ss = serverSocket;
                if (ss == null) break;
                Socket s = ss.accept();
                ExecutorService pool = httpPool;
                if (pool != null) pool.execute(() -> handleClient(s));
                else s.close();
            } catch (Exception e) {
                if (!running) break;
            }
        }
    }

    private void handleClient(Socket sock) {
        try {
            sock.setSoTimeout(20000);
            InputStream in = new BufferedInputStream(sock.getInputStream());
            OutputStream out = new BufferedOutputStream(sock.getOutputStream());
            String header = readHeader(in);
            if (header == null || header.isEmpty()) return;
            String[] lines = header.split("\r\n");
            String[] req = lines[0].split(" ");
            if (req.length < 2) return;
            String method = req[0].toUpperCase(Locale.ROOT);
            String target = req[1];
            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.ROOT), lines[i].substring(c + 1).trim());
            }
            int clen = 0;
            try { clen = Integer.parseInt(headers.getOrDefault("content-length", "0")); } catch (Exception ignore) {}
            if (clen < 0 || clen > MAX_BODY) {
                sendJson(out, 413, err("项目内容超过 64MB 限制"));
                return;
            }
            byte[] body = new byte[clen];
            int off = 0;
            while (off < clen) {
                int n = in.read(body, off, clen - off);
                if (n < 0) break;
                off += n;
            }
            String path = target;
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);

            if ("OPTIONS".equals(method)) {
                sendJson(out, 200, new JSONObject().put("ok", true));
                return;
            }
            if ("GET".equals(method) && path.equals("/api/ping")) {
                JSONObject r = new JSONObject();
                r.put("ok", true).put("app", APP_TAG).put("version", version).put("peerId", peerId).put("peerName", peerName).put("port", getPort());
                sendJson(out, 200, r);
                return;
            }
            if ("GET".equals(method) && path.equals("/api/shares")) {
                JSONObject r = new JSONObject();
                r.put("ok", true).put("peerId", peerId).put("peerName", peerName).put("version", version).put("port", getPort())
                        .put("shares", toJsonArray(store.sharedMeta()));
                sendJson(out, 200, r);
                return;
            }
            String[] parts = path.split("/");
            if (parts.length >= 4 && "api".equals(parts[1]) && "share".equals(parts[2])) {
                String id = urlDec(parts[3]);
                if ("GET".equals(method) && parts.length == 4) {
                    Map<String, Object> d = store.shareData(id);
                    if (d == null) {
                        sendJson(out, 404, err("共享项目不存在或已取消共享"));
                        return;
                    }
                    JSONObject r = toJsonObject(d);
                    r.put("ok", true);
                    sendJson(out, 200, r);
                    return;
                }
                if ("GET".equals(method) && parts.length == 5 && "log".equals(parts[4])) {
                    JSONObject r = new JSONObject();
                    r.put("ok", true).put("logs", toJsonArray(store.logs(id, 100)));
                    sendJson(out, 200, r);
                    return;
                }
                if ("POST".equals(method) && parts.length == 5 && "update".equals(parts[4])) {
                    JSONObject bodyObj;
                    try { bodyObj = new JSONObject(new String(body, StandardCharsets.UTF_8)); }
                    catch (Exception e) { sendJson(out, 400, err("请求格式错误")); return; }
                    String text = bodyObj.optString("text", "");
                    if (text.trim().isEmpty()) { sendJson(out, 400, err("缺少项目内容")); return; }
                    Integer baseRev = null;
                    if (bodyObj.has("baseRev") && !bodyObj.isNull("baseRev")) {
                        try { baseRev = bodyObj.getInt("baseRev"); } catch (Exception ignore) {}
                    }
                    boolean force = bodyObj.optBoolean("force", false);
                    Map<String, Object> res = store.applyShareUpdate(id, text, baseRev,
                            bodyObj.optString("clientId", "remote"), bodyObj.optString("clientName", "局域网"),
                            bodyObj.optString("note", ""), force);
                    JSONObject rj = toJsonObject(res);
                    int code = Boolean.TRUE.equals(res.get("conflict")) ? 409 : (Boolean.TRUE.equals(res.get("ok")) ? 200 : 400);
                    sendJson(out, code, rj);
                    return;
                }
            }
            if ("GET".equals(method) && path.startsWith("/export/") && parts.length >= 4 && "export".equals(parts[1])) {
                String token = parts[2];
                ExportEntry e;
                synchronized (exports) { e = exports.get(token); }
                if (e == null) {
                    sendBytes(out, 404, "text/plain; charset=utf-8", "导出文件不存在或已过期".getBytes(StandardCharsets.UTF_8), null);
                    return;
                }
                String fn = urlEnc(e.filename);
                sendBytes(out, 200, e.mime, e.data, "attachment; filename=\"" + fn + "\"; filename*=UTF-8''" + fn);
                return;
            }
            if ("GET".equals(method) && (path.equals("/") || path.equals("/index.html") || path.equals("/share"))) {
                sendBytes(out, 200, "text/html; charset=utf-8", rootPageHtml().getBytes(StandardCharsets.UTF_8), null);
                return;
            }
            sendJson(out, 404, err("not found"));
        } catch (Exception ignore) {
        } finally {
            try { sock.close(); } catch (Exception ignore) {}
        }
    }

    private String rootPageHtml() {
        StringBuilder sb = new StringBuilder();
        sb.append("<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">")
          .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
          .append("<title>特控火调勘查通 · 局域网共享</title>")
          .append("<style>body{font-family:-apple-system,'Microsoft YaHei',sans-serif;margin:0;background:#f4f5f7;color:#1c2430}main{max-width:720px;margin:0 auto;padding:22px}h1{font-size:20px;color:#b32424}h2{font-size:15px;margin-top:24px}ul{padding-left:20px}li{margin:8px 0;line-height:1.5}a{color:#1f5fbf;word-break:break-all}code{background:#eef1f5;padding:2px 6px;border-radius:6px}.card{background:#fff;border-radius:14px;padding:16px;box-shadow:0 2px 10px rgba(20,30,50,.06);margin-bottom:14px}.muted{color:#6b7480;font-size:13px}</style></head><body><main>");
        sb.append("<div class=\"card\"><h1>特控火调勘查通 · 安卓设备局域网共享</h1>");
        sb.append("<p class=\"muted\">设备：").append(esc(peerName)).append(" · HTTP 端口 ").append(getPort())
          .append(" · 本页仅在局域网内可访问，关闭手机端局域网共享后失效。</p></div>");
        List<ExportEntry> list = new ArrayList<>();
        synchronized (exports) { list.addAll(exports.values()); }
        Collections.sort(list, (a, b) -> Long.compare(b.createdAt, a.createdAt));
        sb.append("<div class=\"card\"><h2>导出文件下载</h2>");
        if (list.isEmpty()) sb.append("<p class=\"muted\">暂无导出文件。请在手机端项目「导出」页点击「生成局域网下载链接」。</p>");
        else {
            sb.append("<ul>");
            for (ExportEntry e : list) {
                sb.append("<li><a href=\"/export/").append(e.token).append("/").append(urlEnc(e.filename)).append("\">")
                  .append(esc(e.filename)).append("</a> <span class=\"muted\">").append(fmtBytes(e.data.length)).append("</span></li>");
            }
            sb.append("</ul>");
        }
        sb.append("</div>");
        List<Map<String, Object>> shares = store.sharedMeta();
        sb.append("<div class=\"card\"><h2>已共享项目（" ).append(shares == null ? 0 : shares.size()).append("）</h2>");
        if (shares == null || shares.isEmpty()) sb.append("<p class=\"muted\">暂无共享项目。请在手机端项目「导出」页开启「共享到局域网」，或确认项目已共享。</p>");
        else {
            sb.append("<p class=\"muted\">电脑端打开「特控火调勘查通 → 局域网空间」，应能看到本设备；点击对应项目的「导入到本机」即可导入。</p><ul>");
            for (Map<String, Object> s : shares) {
                sb.append("<li><b>").append(esc(ProjectModel.str(s.get("projectName")))).append("</b> · 第 ")
                  .append(ProjectModel.lng(s.get("rev"))).append(" 版 · ").append(fmtTime(ProjectModel.lng(s.get("shareUpdatedAt"))))
                  .append("</li>");
            }
            sb.append("</ul>");
        }
        sb.append("</div>");
        sb.append("<p class=\"muted\" style=\"text-align:center\">特控火调勘查通 · 安卓版 v").append(esc(version)).append("</p>");
        sb.append("</main></body></html>");
        return sb.toString();
    }

    private String readHeader(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        int b;
        boolean prevCR = false;
        int crlf = 0;
        while ((b = in.read()) != -1) {
            bo.write(b);
            if (bo.size() > MAX_HDR) return null;
            if (b == '\r') {
                prevCR = true;
            } else if (b == '\n' && prevCR) {
                prevCR = false;
                crlf++;
                if (crlf >= 2) break;
            } else {
                prevCR = false;
                crlf = 0;
            }
        }
        if (bo.size() == 0) return null;
        return new String(bo.toByteArray(), StandardCharsets.UTF_8);
    }

    private void sendJson(OutputStream out, int code, JSONObject obj) {
        try {
            sendBytes(out, code, "application/json; charset=utf-8", obj.toString().getBytes(StandardCharsets.UTF_8), null);
        } catch (Exception ignore) {}
    }

    private void sendBytes(OutputStream out, int code, String ctype, byte[] body, String contentDisp) {
        try {
            String reason = code == 200 ? "OK" : code == 400 ? "Bad Request" : code == 404 ? "Not Found" : code == 409 ? "Conflict" : code == 413 ? "Payload Too Large" : "Error";
            StringBuilder h = new StringBuilder();
            h.append("HTTP/1.1 ").append(code).append(" ").append(reason).append("\r\n");
            h.append("Content-Type: ").append(ctype).append("\r\n");
            h.append("Content-Length: ").append(body.length).append("\r\n");
            h.append("Access-Control-Allow-Origin: *\r\n");
            h.append("Access-Control-Allow-Headers: Content-Type\r\n");
            h.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
            h.append("Cache-Control: no-store\r\n");
            if (contentDisp != null) h.append("Content-Disposition: ").append(contentDisp).append("\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes(StandardCharsets.UTF_8));
            out.write(body);
            out.flush();
        } catch (Exception ignore) {}
    }

    /* ============================== 工具方法 ============================== */

    private static byte[] readAll(InputStream is, int max) throws Exception {
        if (is == null) return new byte[0];
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            bo.write(buf, 0, n);
            if (bo.size() > max) throw new Exception("响应内容过大");
        }
        is.close();
        return bo.toByteArray();
    }

    private static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg == null ? "未知错误" : msg); } catch (Exception ignore) {}
        return o;
    }

    private static JSONObject toJsonObject(Map<String, Object> m) {
        JSONObject o = new JSONObject();
        if (m == null) return o;
        for (Map.Entry<String, Object> e : m.entrySet()) {
            try { o.put(e.getKey(), e.getValue() == null ? JSONObject.NULL : e.getValue()); } catch (Exception ignore) {}
        }
        return o;
    }

    private static JSONArray toJsonArray(List<Map<String, Object>> list) {
        JSONArray arr = new JSONArray();
        if (list != null) {
            for (Map<String, Object> m : list) arr.put(toJsonObject(m));
        }
        return arr;
    }

    private static String urlEnc(String s) {
        try { return URLEncoder.encode(s == null ? "" : s, "UTF-8").replace("+", "%20"); } catch (Exception e) { return ""; }
    }

    private static String urlDec(String s) {
        try { return URLDecoder.decode(s == null ? "" : s, "UTF-8"); } catch (Exception e) { return s == null ? "" : s; }
    }

    private static String trimErr(Exception e) {
        String m = e.getMessage();
        if (m == null) m = e.getClass().getSimpleName();
        if (m.length() > 120) m = m.substring(0, 120);
        return m;
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String fmtBytes(long n) {
        if (n < 1024) return n + " B";
        if (n < 1024 * 1024) return String.format(Locale.ROOT, "%.1f KB", n / 1024.0);
        return String.format(Locale.ROOT, "%.1f MB", n / 1024.0 / 1024.0);
    }

    private static String fmtTime(long ms) {
        if (ms <= 0) return "—";
        try {
            return new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA).format(new java.util.Date(ms));
        } catch (Exception e) { return "—"; }
    }
}
