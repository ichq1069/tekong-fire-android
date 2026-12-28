import com.ichq1069.tekongfire.CompassMath;
import com.ichq1069.tekongfire.LanShareService;
import com.ichq1069.tekongfire.ShareStore;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 纯 Java 协议自测（不依赖 Android）：验证 LanShareService 与 PC 端 lan_share.py 协议一致：
 * ping / shares / share / update 乐观锁 / log / export / root 页 / 客户端 probe+fetch+push。
 */
public class ProtocolTest {
    static int passed = 0;

    static void ok(boolean cond, String name) {
        if (!cond) throw new AssertionError("FAIL: " + name);
        passed++;
        System.out.println("  ok - " + name);
    }

    static void eq(Object a, Object b, String name) {
        boolean same = (a == null) ? (b == null) : a.equals(b);
        if (!same) throw new AssertionError("FAIL: " + name + " expected=" + b + " actual=" + a);
        passed++;
        System.out.println("  ok - " + name + " = " + a);
    }

    static class MemStore implements ShareStore {
        static class Row {
            String id, name, json;
            boolean shared;
            int srev;
            long updatedAt, shareUpdatedAt;
            String shareUpdatedBy = "本机";
        }

        final Map<String, Row> rows = new LinkedHashMap<>();
        final List<Map<String, Object>> logs = new ArrayList<>();
        long now = 1710000000000L;

        Row add(String id, String name, String json, boolean shared, int srev) {
            Row r = new Row();
            r.id = id; r.name = name; r.json = json; r.shared = shared; r.srev = srev;
            r.updatedAt = now; r.shareUpdatedAt = now;
            rows.put(id, r);
            if (shared) log(id, srev, "local", "本机", "开启共享", "");
            return r;
        }

        void log(String pid, int rev, String cid, String cname, String action, String note) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", (long) logs.size() + 1);
            m.put("rev", rev);
            m.put("ts", now);
            m.put("client_id", cid);
            m.put("client_name", cname);
            m.put("action", action);
            m.put("note", note);
            logs.add(m);
        }

        @Override
        public List<Map<String, Object>> sharedMeta() {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Row r : rows.values()) {
                if (!r.shared) continue;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", r.id); m.put("name", r.name); m.put("projectName", r.name); m.put("rev", r.srev);
                m.put("updatedAt", r.updatedAt); m.put("shareUpdatedAt", r.shareUpdatedAt);
                m.put("shareUpdatedBy", r.shareUpdatedBy); m.put("size", r.json.length());
                out.add(m);
            }
            return out;
        }

        @Override
        public Map<String, Object> shareData(String id) {
            Row r = rows.get(id);
            if (r == null || !r.shared) return null;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id); m.put("name", r.name); m.put("projectName", r.name);
            m.put("text", r.json); m.put("json", r.json); m.put("rev", r.srev);
            m.put("updatedAt", r.updatedAt); m.put("shareUpdatedAt", r.shareUpdatedAt);
            m.put("shareUpdatedBy", r.shareUpdatedBy); m.put("shared", true);
            return m;
        }

        @Override
        public Map<String, Object> applyShareUpdate(String id, String text, Integer baseRev, String clientId, String clientName, String note, boolean force) {
            Map<String, Object> res = new LinkedHashMap<>();
            Row r = rows.get(id);
            if (r == null) { res.put("ok", false); res.put("error", "共享项目不存在"); return res; }
            if (!r.shared) { res.put("ok", false); res.put("error", "该项目未共享"); return res; }
            if (text.equals(r.json)) {
                res.put("ok", true); res.put("unchanged", true); res.put("folder", r.id); res.put("name", r.name);
                res.put("shareRev", r.srev); res.put("shared", true); res.put("modified", r.updatedAt);
                return res;
            }
            int br = baseRev == null ? -1 : baseRev;
            if (!force && br != r.srev) {
                log(id, r.srev, clientId, clientName, "拒绝更新（版本冲突）", "基于第 " + br + " 版，共享当前第 " + r.srev + " 版");
                res.put("ok", false); res.put("conflict", true);
                res.put("baseRev", baseRev == null ? JSONObject.NULL : baseRev);
                res.put("error", "共享项目已被更新到第 " + r.srev + " 版，请先获取最新版本再保存");
                res.put("shareRev", r.srev); res.put("shareUpdatedAt", r.shareUpdatedAt); res.put("name", r.name);
                return res;
            }
            now += 1000;
            r.json = text; r.srev += 1; r.updatedAt = now; r.shareUpdatedAt = now; r.shareUpdatedBy = clientName;
            log(id, r.srev, clientId, clientName, force ? "强制更新" : "远程更新", note);
            res.put("ok", true); res.put("unchanged", false); res.put("folder", r.id); res.put("name", r.name);
            res.put("shareRev", r.srev); res.put("shared", true); res.put("modified", now); res.put("revision", r.srev + 1);
            return res;
        }

        @Override
        public List<Map<String, Object>> logs(String id, int limit) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (int i = logs.size() - 1; i >= 0 && out.size() < limit; i--) out.add(new LinkedHashMap<>(logs.get(i)));
            return out;
        }
    }

    static class Resp { int code; String body; }

    static Resp request(String method, String url, JSONObject body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(6000);
        c.setRequestMethod(method);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] raw = body.toString().getBytes(StandardCharsets.UTF_8);
            OutputStream os = c.getOutputStream();
            os.write(raw); os.flush(); os.close();
        } else {
            c.setRequestProperty("Accept", "application/json");
        }
        int code = c.getResponseCode();
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        byte[] b = readAll(is);
        c.disconnect();
        Resp r = new Resp(); r.code = code; r.body = new String(b, StandardCharsets.UTF_8);
        return r;
    }

    static byte[] readAll(InputStream is) throws Exception {
        if (is == null) return new byte[0];
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = is.read(buf)) != -1) bo.write(buf, 0, n);
        is.close();
        return bo.toByteArray();
    }

    static void testCompass() {
        float[] r = CompassMath.headingFromMatrix(new float[]{1, 0, 0, 0, 0, -1, 0, 1, 0});
        eq(CompassMath.directionFromHeading(r[0]), "由南向北", "compass upright north");
        r = CompassMath.headingFromMatrix(new float[]{0, 0, -1, -1, 0, 0, 0, 1, 0});
        eq(CompassMath.directionFromHeading(r[0]), "由西向东", "compass upright east");
        r = CompassMath.headingFromMatrix(new float[]{0.7071f, 0, -0.7071f, -0.7071f, 0, -0.7071f, 0, 1, 0});
        eq(CompassMath.directionFromHeading(r[0]), "由西南向东北", "compass upright NE");
        r = CompassMath.headingFromMatrix(new float[]{1, 0, 0, 0, 0.766f, -0.643f, 0, 0.643f, 0.766f});
        ok(Math.abs(r[0]) < 1.5f, "compass tilt 50 down keeps north heading (" + r[0] + ")");
        eq(CompassMath.directionFromHeading(r[0]), "由南向北", "compass tilt 50 down direction");
        ok(r[1] < -0.7f, "compass tilt 50 camZ negative (" + r[1] + ")");
        r = CompassMath.headingFromMatrix(new float[]{1, 0, 0, 0, 1, 0, 0, 0, 1});
        eq(CompassMath.directionFromHeading(r[0]), "由南向北", "compass flat top north");
        r = CompassMath.headingFromMatrix(new float[]{0, 1, 0, -1, 0, 0, 0, 0, 1});
        eq(CompassMath.directionFromHeading(r[0]), "由西向东", "compass flat top east");
        r = CompassMath.headingFromMatrix(new float[]{-1, 0, 0, 0, -1, 0, 0, 0, 1});
        eq(CompassMath.directionFromHeading(r[0]), "由北向南", "compass flat top south");
        r = CompassMath.headingFromMatrix(new float[]{1, 0, 0, 0, 0.9848f, -0.1736f, 0, 0.1736f, 0.9848f});
        eq(CompassMath.directionFromHeading(r[0]), "由南向北", "compass tilt 80 down uses top-edge heading");
        eq(CompassMath.directionFromHeading(270f), "由东向西", "compass 270 W");
        eq(CompassMath.directionFromHeading(315f), "由东南向西北", "compass 315 NW");
        eq(CompassMath.directionFromHeading(359f), "由南向北", "compass 359 N");
        eq(CompassMath.directionFromHeading(23f), "由西南向东北", "compass 23 boundary NE");
        ok(CompassMath.directionFromHeading(Float.NaN) == null, "compass NaN -> null");
    }

    public static void main(String[] args) throws Exception {
        testCompass();
        MemStore store = new MemStore();
        String baseJson = "{\"projectName\":\"测试项目\",\"pages\":{\"plan\":{\"objects\":[]},\"map\":{\"objects\":[]}}}";
        store.add("p_abc123", "测试项目", baseJson, true, 1);
        String selfId = "peer_android0001";
        LanShareService svc = new LanShareService(store, "1.0.0", selfId, "安卓测试机", 48965, 48966);
        ok(svc.start(), "lan service start (port " + svc.getPort() + ")");
        int port = svc.getPort();
        String base = "http://127.0.0.1:" + port;
        try {
            Resp r = request("GET", base + "/api/ping", null);
            eq(r.code, 200, "ping http 200");
            JSONObject ping = new JSONObject(r.body);
            eq(ping.optString("app"), "tekong-fire-investigate", "ping app tag");
            eq(ping.optString("peerId"), selfId, "ping peerId");
            eq(ping.optString("peerName"), "安卓测试机", "ping peerName");

            r = request("GET", base + "/api/shares", null);
            JSONObject shares = new JSONObject(r.body);
            eq(shares.optJSONArray("shares").length(), 1, "shares count");
            eq(shares.optJSONArray("shares").getJSONObject(0).optString("projectName"), "测试项目", "share projectName");
            eq(shares.optJSONArray("shares").getJSONObject(0).optInt("rev"), 1, "share rev");

            r = request("GET", base + "/api/share/p_abc123", null);
            eq(r.code, 200, "share fetch http 200");
            JSONObject sh = new JSONObject(r.body);
            ok(sh.optBoolean("ok"), "share fetch ok");
            eq(sh.optInt("rev"), 1, "share fetch rev=1");
            ok(sh.optString("text").contains("测试项目"), "share fetch text present");
            r = request("GET", base + "/api/share/p_missing", null);
            eq(r.code, 404, "missing share -> 404");

            String json2 = baseJson.replace("测试项目", "测试项目-远程修改");
            r = request("POST", base + "/api/share/p_abc123/update", new JSONObject().put("text", json2).put("baseRev", 1).put("clientId", "peer_pc").put("clientName", "电脑端").put("note", "远程修改"));
            eq(r.code, 200, "update with baseRev=1 -> 200");
            JSONObject upd = new JSONObject(r.body);
            ok(upd.optBoolean("ok"), "update ok");
            eq(upd.optInt("shareRev"), 2, "update rev=2");

            r = request("POST", base + "/api/share/p_abc123/update", new JSONObject().put("text", baseJson).put("baseRev", 1).put("clientId", "peer_pc").put("clientName", "电脑端"));
            eq(r.code, 409, "stale baseRev -> 409");
            JSONObject conf = new JSONObject(r.body);
            ok(conf.optBoolean("conflict"), "conflict flag true");
            eq(conf.optInt("shareRev"), 2, "conflict shareRev=2");

            r = request("GET", base + "/api/share/p_abc123/log", null);
            JSONObject lg = new JSONObject(r.body);
            JSONArray logs = lg.optJSONArray("logs");
            ok(logs != null, "logs array present");
            ok(logs.length() >= 3, "logs length >= 3 (" + (logs == null ? 0 : logs.length()) + ")");
            boolean hasReject = false, hasRemote = false;
            for (int i = 0; i < logs.length(); i++) {
                String a = logs.getJSONObject(i).optString("action");
                if (a.contains("拒绝")) hasReject = true;
                if (a.contains("远程更新")) hasRemote = true;
            }
            ok(hasReject, "log has conflict reject");
            ok(hasRemote, "log has remote update");

            String token = svc.addExport("报告.html", "text/html", "<h1>hello</h1>".getBytes(StandardCharsets.UTF_8));
            r = request("GET", base + "/export/" + token + "/report.html", null);
            eq(r.code, 200, "export download http 200");
            ok(r.body.contains("hello"), "export download body");
            JSONArray urls = svc.exportUrls(token, "报告.html");
            ok(urls.length() >= 1, "export urls non-empty");

            r = request("GET", base + "/", null);
            ok(r.body.contains("测试项目"), "root page lists shared project");
            ok(r.body.contains("报告.html") || r.body.contains("%E6%8A%A5%E5%91%8A"), "root page lists export file");

            JSONObject probe = svc.probePeer("127.0.0.1:" + port);
            ok(probe.optBoolean("ok"), "probePeer ok");
            eq(probe.optJSONObject("peer").optString("peerName"), "安卓测试机", "probe peerName");
            JSONObject fetched = svc.fetchShare(selfId, "p_abc123");
            ok(fetched.optBoolean("ok"), "fetchShare ok");
            ok(fetched.optString("text").contains("远程修改"), "fetchShare sees latest text");
            eq(fetched.optInt("rev"), 2, "fetchShare rev=2");
            JSONObject pushed = svc.pushShare(selfId, "p_abc123", baseJson, 2, "客户端推送");
            ok(pushed.optBoolean("ok"), "pushShare ok");
            eq(pushed.optInt("shareRev"), 3, "pushShare rev=3");
            String staleJson = baseJson.replace("测试项目", "测试项目-过期修改");
            JSONObject stale = svc.pushShare(selfId, "p_abc123", staleJson, 2, "过期推送");
            ok(stale.optBoolean("conflict"), "pushShare stale baseRev -> conflict");
            eq(stale.optInt("shareRev"), 3, "pushShare conflict shareRev=3");
            JSONObject fetchedLog = svc.fetchLog(selfId, "p_abc123");
            ok(fetchedLog.optBoolean("ok"), "fetchLog ok");

            JSONObject st = svc.status();
            ok(st.optBoolean("enabled"), "status enabled");
            eq(st.optInt("port"), port, "status port");
            ok(st.optJSONArray("localIps") != null, "status localIps present");
            ok(st.optJSONArray("shares") != null && st.optJSONArray("shares").length() == 1, "status shares=1");

            System.out.println("PROTOCOL TEST OK (" + passed + " checks)");
        } finally {
            svc.stop();
        }
    }
}
