package com.ichq1069.tekongfire;

import android.content.Context;
import android.content.res.AssetManager;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 本机回环服务（仅 127.0.0.1）：托管 Web UI 静态资源（assets/www）并提供 /api/app/* 接口。
 * 不走 addJavascriptInterface，避免大项目 JSON / 照片 base64 经 Binder 传递的大小限制；
 * 每次启动生成随机 token，index.html 注入 meta，接口请求需带 X-TK-Token。
 */
public class LocalApiServer {
    public interface Handler {
        JSONObject handle(String action, JSONObject args) throws Exception;
    }

    private static final int BASE_PORT = 48764;
    private static final int MAX_BODY = 64 * 1024 * 1024;
    private static final int MAX_HDR = 64 * 1024;

    private final Context ctx;
    private final Handler handler;
    private final String token;
    private ServerSocket serverSocket;
    private int port = 0;
    private volatile boolean running = false;
    private ExecutorService pool;
    private Thread acceptThread;

    public LocalApiServer(Context ctx, Handler handler) {
        this.ctx = ctx.getApplicationContext();
        this.handler = handler;
        this.token = ProjectModel.randomHex(16);
    }

    public String getToken() { return token; }
    public int getPort() { return port; }

    public synchronized int start() throws Exception {
        if (running) return port;
        ServerSocket ss = null;
        int bound = 0;
        Exception last = null;
        InetAddress loop = InetAddress.getByName("127.0.0.1");
        for (int p = BASE_PORT; p < BASE_PORT + 20; p++) {
            try {
                ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress(loop, p));
                bound = p;
                break;
            } catch (Exception e) {
                last = e;
                try { if (ss != null) ss.close(); } catch (Exception ignore) {}
                ss = null;
            }
        }
        if (ss == null) throw new Exception("本机界面端口被占用：" + (last == null ? "" : last.getMessage()));
        serverSocket = ss;
        port = bound;
        running = true;
        pool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "tk-local-req");
            t.setDaemon(true);
            return t;
        });
        acceptThread = new Thread(this::acceptLoop, "tk-local-http");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    public synchronized void stop() {
        if (!running) return;
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignore) {}
        if (pool != null) pool.shutdownNow();
        serverSocket = null;
        pool = null;
    }

    private void acceptLoop() {
        while (running) {
            try {
                ServerSocket ss = serverSocket;
                if (ss == null) break;
                Socket s = ss.accept();
                ExecutorService p = pool;
                if (p != null) p.execute(() -> handleClient(s));
                else s.close();
            } catch (Exception e) {
                if (!running) break;
            }
        }
    }

    private void handleClient(Socket sock) {
        try {
            sock.setSoTimeout(60000);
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
                sendJson(out, 413, err("请求内容过大"));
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
                sendBytes(out, 200, "text/plain; charset=utf-8", new byte[0], null);
                return;
            }
            if (path.startsWith("/api/app/")) {
                String tokenHeader = headers.getOrDefault("x-tk-token", "");
                if (!token.equals(tokenHeader)) {
                    sendJson(out, 403, err("forbidden"));
                    return;
                }
                String action = path.substring("/api/app/".length());
                JSONObject args;
                try {
                    String raw = new String(body, StandardCharsets.UTF_8).trim();
                    args = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
                } catch (Exception e) {
                    sendJson(out, 200, err("请求格式错误"));
                    return;
                }
                JSONObject res;
                try {
                    res = handler.handle(action, args);
                    if (res == null) res = err("接口无返回");
                } catch (Exception e) {
                    res = err(e.getMessage() == null ? String.valueOf(e) : e.getMessage());
                }
                sendJson(out, 200, res);
                return;
            }
            // 静态资源
            if ("GET".equals(method) || "HEAD".equals(method)) {
                String rel = path.equals("/") ? "/index.html" : path;
                if (rel.contains("..")) {
                    sendBytes(out, 404, "text/plain; charset=utf-8", "not found".getBytes(StandardCharsets.UTF_8), null);
                    return;
                }
                AssetManager am = ctx.getAssets();
                String assetPath = "www" + rel;
                try {
                    byte[] data = readAll(am.open(assetPath), MAX_BODY);
                    if (rel.equals("/index.html")) {
                        String html = new String(data, StandardCharsets.UTF_8).replace("__TK_LOCAL_TOKEN__", token);
                        data = html.getBytes(StandardCharsets.UTF_8);
                    }
                    sendBytes(out, 200, mimeOf(rel), data, null);
                } catch (Exception e) {
                    sendBytes(out, 404, "text/plain; charset=utf-8", "not found".getBytes(StandardCharsets.UTF_8), null);
                }
                return;
            }
            sendJson(out, 404, err("not found"));
        } catch (Exception ignore) {
        } finally {
            try { sock.close(); } catch (Exception ignore) {}
        }
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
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

    private static byte[] readAll(InputStream is, int max) throws Exception {
        if (is == null) return new byte[0];
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) {
                bo.write(buf, 0, n);
                if (bo.size() > max) throw new Exception("文件过大");
            }
            return bo.toByteArray();
        } finally {
            try { is.close(); } catch (Exception ignore) {}
        }
    }

    private static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg == null ? "未知错误" : msg); } catch (Exception ignore) {}
        return o;
    }

    private void sendJson(OutputStream out, int code, JSONObject obj) {
        try { sendBytes(out, code, "application/json; charset=utf-8", obj.toString().getBytes(StandardCharsets.UTF_8), null); } catch (Exception ignore) {}
    }

    private void sendBytes(OutputStream out, int code, String ctype, byte[] body, String disp) {
        try {
            String reason = code == 200 ? "OK" : code == 403 ? "Forbidden" : code == 404 ? "Not Found" : code == 413 ? "Payload Too Large" : "Error";
            StringBuilder h = new StringBuilder();
            h.append("HTTP/1.1 ").append(code).append(" ").append(reason).append("\r\n");
            h.append("Content-Type: ").append(ctype).append("\r\n");
            h.append("Content-Length: ").append(body.length).append("\r\n");
            h.append("Cache-Control: no-store\r\n");
            if (disp != null) h.append("Content-Disposition: ").append(disp).append("\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes(StandardCharsets.UTF_8));
            out.write(body);
            out.flush();
        } catch (Exception ignore) {}
    }
}
