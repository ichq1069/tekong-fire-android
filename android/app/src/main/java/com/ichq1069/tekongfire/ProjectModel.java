package com.ichq1069.tekongfire;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Map;

/**
 * 项目数据模型工具：生成与 PC 端「特控火调勘查通」v3.x 兼容的项目 JSON，
 * 并从数据库行提取项目列表中需要的摘要信息。
 */
public final class ProjectModel {
    public static final String APP_NAME = "特控火调勘查通";
    public static final String ANDROID_VERSION = "1.5.0";
    public static final String VERSION_DISPLAY = "Version: v1.5.0-ANDROID";
    public static final String APP_AUTHOR = "刘灿";
    public static final String APP_COPYRIGHT = "© 2026 Teko（特控）版权所有  作者：刘灿";

    private static final SecureRandom RND = new SecureRandom();

    private ProjectModel() {}

    public static String randomHex(int bytes) {
        byte[] b = new byte[bytes];
        RND.nextBytes(b);
        StringBuilder sb = new StringBuilder(bytes * 2);
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    public static String newId(String prefix) { return prefix + randomHex(6); }

    public static long now() { return System.currentTimeMillis(); }

    public static String sha256(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest((s == null ? "" : s).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(d.length * 2);
            for (byte x : d) sb.append(String.format("%02x", x & 0xff));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String todayCN() {
        try {
            return new SimpleDateFormat("yyyy年MM月dd日", Locale.CHINA).format(new Date());
        } catch (Exception e) {
            return "";
        }
    }

    public static String sanitizeName(String name) {
        String s = name == null ? "" : name.trim();
        if (s.isEmpty()) s = "未命名项目";
        if (s.length() > 60) s = s.substring(0, 60);
        return s;
    }

    public static String str(Object o) { return o == null ? "" : String.valueOf(o); }

    public static long lng(Object o) {
        if (o == null) return 0L;
        if (o instanceof Number) return ((Number) o).longValue();
        if (o instanceof Boolean) return ((Boolean) o) ? 1L : 0L;
        try { return Long.parseLong(String.valueOf(o).trim()); } catch (Exception e) { return 0L; }
    }

    public static boolean bool(Object o) {
        if (o == null) return false;
        if (o instanceof Boolean) return (Boolean) o;
        if (o instanceof Number) return ((Number) o).longValue() != 0L;
        String s = String.valueOf(o).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    private static JSONObject blankPage(boolean isMap) {
        JSONObject layer = new JSONObject();
        try {
            layer.put("id", "layer_default").put("name", "默认图层").put("visible", true).put("locked", false);
            JSONObject view3d = new JSONObject();
            view3d.put("wallHeight", 2.8).put("showSymbols", true).put("showImages", true).put("showLabels", true);
            int scale = isMap ? 500 : 100;
            JSONObject page = new JSONObject();
            page.put("title", isMap ? "火灾现场方位图" : "火灾现场平面图");
            page.put("scale", scale);
            page.put("infinite", false);
            page.put("bwExport", false);
            page.put("bwFireColor", true);
            page.put("bwAreaColor", true);
            page.put("view3d", view3d);
            page.put("layers", new JSONArray().put(layer));
            page.put("activeLayerId", "layer_default");
            JSONArray objs = new JSONArray();
            JSONObject compass = new JSONObject();
            compass.put("id", newId("o")).put("type", "compass").put("x", 334).put("y", 102)
                    .put("size", 32).put("rot", 0).put("layerId", "layer_default");
            objs.put(compass);
            JSONObject legend = new JSONObject();
            legend.put("id", newId("o")).put("type", "legend").put("x", 300).put("y", 193)
                    .put("w", 110).put("h", 84).put("title", "图 例").put("scaleText", "1:" + scale)
                    .put("location", "").put("unit", "").put("drafter", "").put("reviewer", "")
                    .put("date", todayCN()).put("layerId", "layer_default");
            objs.put(legend);
            page.put("objects", objs);
            return page;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static JSONObject blankStats() {
        JSONObject stats = new JSONObject();
        try {
            String hid = newId("st");
            JSONObject hh = new JSONObject();
            hh.put("id", hid).put("no", "").put("owner", "").put("address", "").put("contact", "")
                    .put("phone", "").put("date", "").put("note", "")
                    .put("buildings", new JSONArray()).put("equipment", new JSONArray());
            stats.put("version", 1);
            stats.put("activeHouseholdId", hid);
            stats.put("households", new JSONArray().put(hh));
            stats.put("source", "");
            stats.put("sourceFile", "");
            stats.put("updatedAt", "");
        } catch (Exception e) {
            // ignore
        }
        return stats;
    }

    /** 生成与 PC 端 newProject() 结构一致的空项目 JSON 文本。 */
    public static String blankProjectJson(String name, JSONObject info) {
        try {
            JSONObject proj = new JSONObject();
            proj.put("version", 1);
            proj.put("paper", "A3");
            proj.put("activePage", "plan");
            proj.put("projectName", sanitizeName(name));
            JSONObject pages = new JSONObject();
            pages.put("plan", blankPage(false));
            pages.put("map", blankPage(true));
            proj.put("pages", pages);
            proj.put("stats", blankStats());
            JSONObject timeline = new JSONObject();
            timeline.put("version", 1);
            timeline.put("events", new JSONArray());
            proj.put("timeline", timeline);
            JSONObject records = new JSONObject();
            records.put("version", 1);
            records.put("activeInquiryId", "");
            records.put("activeInspectionId", "");
            records.put("inquiries", new JSONArray());
            records.put("inspections", new JSONArray());
            proj.put("records", records);

            JSONObject mobile = new JSONObject();
            mobile.put("schema", 1);
            mobile.put("unit", info != null ? info.optString("unit", "") : "");
            mobile.put("address", info != null ? info.optString("address", "") : "");
            mobile.put("fireTime", info != null ? info.optString("fireTime", "") : "");
            mobile.put("investigator", info != null ? info.optString("investigator", "") : "");
            mobile.put("notes", info != null ? info.optString("notes", "") : "");
            mobile.put("photos", new JSONArray());
            mobile.put("videos", new JSONArray());
            mobile.put("createdAt", now());
            mobile.put("updatedAt", now());

            JSONObject meta = new JSONObject();
            meta.put("app", APP_NAME);
            meta.put("version", ANDROID_VERSION);
            meta.put("author", APP_AUTHOR);
            meta.put("copyright", APP_COPYRIGHT);
            meta.put("platform", "android");
            meta.put("mobile", mobile);
            proj.put("appMeta", meta);
            proj.put("customSymbols", new JSONArray());
            return proj.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** 从数据库行（含 json 字段）生成项目列表摘要。 */
    public static JSONObject info(Map<String, Object> row) {
        JSONObject out = new JSONObject();
        try {
            String id = str(row.get("id"));
            String name = str(row.get("name"));
            String json = str(row.get("json"));
            out.put("id", id);
            out.put("folder", id);
            out.put("name", name);
            out.put("projectName", name);
            out.put("modified", lng(row.get("updated_at")));
            out.put("createdAt", lng(row.get("created_at")));
            out.put("revision", (int) lng(row.get("revision")));
            out.put("shared", bool(row.get("shared")));
            out.put("shareRev", (int) lng(row.get("share_rev")));
            out.put("shareUpdatedAt", lng(row.get("share_updated_at")));
            out.put("shareUpdatedBy", str(row.get("share_updated_by")));
            out.put("objects", 0);
            out.put("size", json.length());

            JSONObject mobileOut = new JSONObject();
            mobileOut.put("unit", "");
            mobileOut.put("address", "");
            mobileOut.put("fireTime", "");
            mobileOut.put("investigator", "");
            mobileOut.put("notesLen", 0);
            mobileOut.put("photoCount", 0);
            mobileOut.put("photoThumbs", new JSONArray());
            out.put("mobile", mobileOut);
            out.put("statsInfo", new JSONObject().put("households", 0).put("buildings", 0).put("equipment", 0).put("hasData", false));
            out.put("timelineInfo", new JSONObject().put("events", 0).put("hasData", false));
            out.put("recordsInfo", new JSONObject().put("inquiries", 0).put("inspections", 0).put("hasData", false));
            out.put("hasStats", false);

            try {
                JSONObject data = new JSONObject(json);
                String pn = data.optString("projectName", "");
                if (!pn.isEmpty()) out.put("projectName", pn);
                JSONObject pages = data.optJSONObject("pages");
                if (pages != null) {
                    JSONObject plan = pages.optJSONObject("plan");
                    JSONObject map = pages.optJSONObject("map");
                    if (plan != null) out.put("planTitle", plan.optString("title", "火灾现场平面图"));
                    if (map != null) out.put("mapTitle", map.optString("title", "火灾现场方位图"));
                    int n = (plan != null && plan.optJSONArray("objects") != null ? plan.optJSONArray("objects").length() : 0)
                            + (map != null && map.optJSONArray("objects") != null ? map.optJSONArray("objects").length() : 0);
                    out.put("objects", n);
                }
                JSONObject stats = data.optJSONObject("stats");
                if (stats != null) {
                    JSONArray hs = stats.optJSONArray("households");
                    int hcount = 0, bcount = 0, ecount = 0;
                    if (hs != null) {
                        for (int i = 0; i < hs.length(); i++) {
                            JSONObject h = hs.optJSONObject(i);
                            if (h == null) continue;
                            int b = countRows(h.optJSONArray("buildings"));
                            int e = countRows(h.optJSONArray("equipment"));
                            bcount += b;
                            ecount += e;
                            if (b > 0 || e > 0) hcount++;
                        }
                    }
                    out.put("statsInfo", new JSONObject().put("households", hcount).put("buildings", bcount).put("equipment", ecount).put("hasData", hcount + bcount + ecount > 0));
                    out.put("hasStats", hcount + bcount + ecount > 0);
                }
                JSONObject tl = data.optJSONObject("timeline");
                if (tl != null) {
                    JSONArray evs = tl.optJSONArray("events");
                    int tcnt = 0;
                    if (evs != null) {
                        for (int i = 0; i < evs.length(); i++) {
                            JSONObject ev = evs.optJSONObject(i);
                            if (ev == null) continue;
                            if (!ev.optString("time", "").trim().isEmpty() || !ev.optString("content", "").trim().isEmpty() || !ev.optString("source", "").trim().isEmpty()) tcnt++;
                        }
                    }
                    out.put("timelineInfo", new JSONObject().put("events", tcnt).put("hasData", tcnt > 0));
                }
                JSONObject rc = data.optJSONObject("records");
                if (rc != null) {
                    JSONArray iq = rc.optJSONArray("inquiries");
                    JSONArray is = rc.optJSONArray("inspections");
                    int iqn = iq != null ? iq.length() : 0;
                    int isn = is != null ? is.length() : 0;
                    out.put("recordsInfo", new JSONObject().put("inquiries", iqn).put("inspections", isn).put("hasData", iqn + isn > 0));
                }
                JSONObject meta = data.optJSONObject("appMeta");
                if (meta != null) {
                    JSONObject ls = meta.optJSONObject("lanSource");
                    if (ls != null) out.put("lanSource", ls);
                    JSONObject mob = meta.optJSONObject("mobile");
                    if (mob != null) {
                        mobileOut.put("unit", mob.optString("unit", ""));
                        mobileOut.put("address", mob.optString("address", ""));
                        mobileOut.put("fireTime", mob.optString("fireTime", ""));
                        mobileOut.put("investigator", mob.optString("investigator", ""));
                        mobileOut.put("notesLen", mob.optString("notes", "").length());
                        JSONArray photos = mob.optJSONArray("photos");
                        if (photos != null) {
                            mobileOut.put("photoCount", photos.length());
                            JSONArray thumbs = new JSONArray();
                            for (int i = 0; i < photos.length() && i < 3; i++) {
                                JSONObject ph = photos.optJSONObject(i);
                                if (ph != null) {
                                    String th = ph.optString("thumb", "");
                                    if (!th.isEmpty()) thumbs.put(th);
                                }
                            }
                            mobileOut.put("photoThumbs", thumbs);
                        }
                        JSONArray vids = mob.optJSONArray("videos");
                        if (vids != null) mobileOut.put("videoCount", vids.length());
                    }
                }
            } catch (Exception e) {
                out.put("error", e.getMessage() == null ? "项目内容解析失败" : e.getMessage());
            }
        } catch (Exception e) {
            try { out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignore) {}
        }
        return out;
    }

    private static int countRows(JSONArray arr) {
        if (arr == null) return 0;
        int n = 0;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && !o.optString("name", "").trim().isEmpty()) n++;
        }
        return n;
    }
}
