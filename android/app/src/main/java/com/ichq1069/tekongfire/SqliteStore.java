package com.ichq1069.tekongfire;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 与 PC 端 database.py 等价的精简项目数据库（SQLite）。 */
public class SqliteStore extends SQLiteOpenHelper implements ShareStore {
    private static final String DB_NAME = "tekong_fire_android.db";
    private static final int DB_VERSION = 1;
    /** 列表/元数据查询列（不含 json）：大项目 json 可达数十 MB，禁止随元数据一起 SELECT *。 */
    private static final String META_COLS = "id,name,content_hash,created_at,updated_at,revision,shared,share_rev,share_updated_at,share_updated_by";
    /** SQLite CursorWindow 单行上限约 2MB，大 JSON 分块读取（字符数）。 */
    private static final int JSON_CHUNK_CHARS = 128 * 1024;

    public SqliteStore(Context ctx) {
        super(ctx.getApplicationContext(), DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS projects(" +
                "id TEXT PRIMARY KEY, name TEXT, json TEXT, content_hash TEXT, " +
                "created_at INTEGER, updated_at INTEGER, revision INTEGER DEFAULT 1, " +
                "shared INTEGER DEFAULT 0, share_rev INTEGER DEFAULT 0, " +
                "share_updated_at INTEGER DEFAULT 0, share_updated_by TEXT DEFAULT '')");
        db.execSQL("CREATE TABLE IF NOT EXISTS share_log(" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, rev INTEGER, ts INTEGER, " +
                "client_id TEXT, client_name TEXT, action TEXT, note TEXT)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_sharelog_pid ON share_log(project_id, id DESC)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // v1：后续版本在此追加迁移
    }

    private static Map<String, Object> rowFrom(Cursor c) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", c.getString(c.getColumnIndexOrThrow("id")));
        m.put("name", c.getString(c.getColumnIndexOrThrow("name")));
        m.put("content_hash", c.getString(c.getColumnIndexOrThrow("content_hash")));
        m.put("created_at", c.getLong(c.getColumnIndexOrThrow("created_at")));
        m.put("updated_at", c.getLong(c.getColumnIndexOrThrow("updated_at")));
        m.put("revision", c.getInt(c.getColumnIndexOrThrow("revision")));
        m.put("shared", c.getInt(c.getColumnIndexOrThrow("shared")));
        m.put("share_rev", c.getInt(c.getColumnIndexOrThrow("share_rev")));
        m.put("share_updated_at", c.getLong(c.getColumnIndexOrThrow("share_updated_at")));
        m.put("share_updated_by", c.getString(c.getColumnIndexOrThrow("share_updated_by")));
        return m;
    }

    private static Map<String, Object> rowById(SQLiteDatabase db, String id) {
        Cursor c = db.rawQuery("SELECT " + META_COLS + " FROM projects WHERE id=?", new String[]{String.valueOf(id)});
        try {
            if (c.moveToFirst()) return rowFrom(c);
        } finally {
            c.close();
        }
        return null;
    }

    /**
     * 读取项目 JSON。Android CursorWindow 单行容量约 2MB，含多张照片的项目 JSON 常超过该上限，
     * 直接 SELECT json 会报 "Row too big to fit into CursorWindow"；改用 length() + substr() 分块读取拼接。
     */
    private static String readJson(SQLiteDatabase db, String id) {
        String sid = String.valueOf(id);
        long len = -1;
        Cursor c = db.rawQuery("SELECT length(json) FROM projects WHERE id=?", new String[]{sid});
        try {
            if (c.moveToFirst() && !c.isNull(0)) len = c.getLong(0);
        } finally {
            c.close();
        }
        if (len <= 0) return "";
        StringBuilder sb = new StringBuilder((int) Math.min(len, 16L * 1024 * 1024));
        for (long off = 0; off < len; off += JSON_CHUNK_CHARS) {
            Cursor c2 = db.rawQuery("SELECT substr(json," + (off + 1) + "," + JSON_CHUNK_CHARS + ") FROM projects WHERE id=?", new String[]{sid});
            try {
                if (c2.moveToFirst() && !c2.isNull(0)) {
                    String part = c2.getString(0);
                    if (part == null || part.isEmpty()) break;
                    sb.append(part);
                }
            } finally {
                c2.close();
            }
        }
        return sb.toString();
    }

    public synchronized List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        Cursor c = db.rawQuery("SELECT " + META_COLS + " FROM projects ORDER BY updated_at DESC", null);
        try {
            while (c.moveToNext()) {
                Map<String, Object> row = rowFrom(c);
                row.put("json", readJson(db, ProjectModel.str(row.get("id"))));
                out.add(row);
            }
        } finally {
            c.close();
        }
        return out;
    }

    public synchronized Map<String, Object> get(String id) {
        SQLiteDatabase db = getReadableDatabase();
        Map<String, Object> row = rowById(db, id);
        if (row != null) row.put("json", readJson(db, id));
        return row;
    }

    public synchronized int count() {
        SQLiteDatabase db = getReadableDatabase();
        Cursor c = db.rawQuery("SELECT COUNT(*) FROM projects", null);
        try {
            if (c.moveToFirst()) return c.getInt(0);
        } finally {
            c.close();
        }
        return 0;
    }

    private static String uniqueName(SQLiteDatabase db, String base, String excludeId) {
        String b = ProjectModel.sanitizeName(base);
        String name = b;
        int i = 2;
        while (true) {
            Cursor c = db.rawQuery("SELECT id FROM projects WHERE name=? AND id<>?", new String[]{name, excludeId == null ? "" : excludeId});
            boolean exists;
            try { exists = c.moveToFirst(); } finally { c.close(); }
            if (!exists) return name;
            name = b + "_" + i;
            i++;
        }
    }

    private static void log(SQLiteDatabase db, String pid, int rev, String clientId, String clientName, String action, String note) {
        try {
            ContentValues cv = new ContentValues();
            cv.put("project_id", pid);
            cv.put("rev", rev);
            cv.put("ts", System.currentTimeMillis());
            cv.put("client_id", cut(clientId, 80));
            cv.put("client_name", cut(clientName, 80));
            cv.put("action", cut(action, 60));
            cv.put("note", cut(note, 500));
            db.insert("share_log", null, cv);
            db.execSQL("DELETE FROM share_log WHERE project_id=? AND id NOT IN (SELECT id FROM share_log WHERE project_id=? ORDER BY id DESC LIMIT 200)", new Object[]{pid, pid});
        } catch (Exception ignore) {}
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }

    public synchronized Map<String, Object> create(String name, String json) {
        Map<String, Object> res = new HashMap<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            String pid = "p_" + ProjectModel.randomHex(6);
            String uname = uniqueName(db, name, "");
            long now = System.currentTimeMillis();
            String h = ProjectModel.sha256(json);
            ContentValues cv = new ContentValues();
            cv.put("id", pid);
            cv.put("name", uname);
            cv.put("json", json);
            cv.put("content_hash", h);
            cv.put("created_at", now);
            cv.put("updated_at", now);
            cv.put("revision", 1);
            cv.put("shared", 0);
            cv.put("share_rev", 0);
            cv.put("share_updated_at", 0);
            cv.put("share_updated_by", "");
            db.insertOrThrow("projects", null, cv);
            db.setTransactionSuccessful();
            res.put("ok", true);
            res.put("folder", pid);
            res.put("id", pid);
            res.put("name", uname);
            res.put("shareRev", 0);
            res.put("shared", false);
            res.put("modified", now);
            res.put("revision", 1);
        } catch (Exception e) {
            res.put("ok", false);
            res.put("error", String.valueOf(e.getMessage()));
        } finally {
            db.endTransaction();
        }
        return res;
    }

    public synchronized Map<String, Object> save(String pid, String text, Integer baseRev, boolean force,
                                                 String reason, String clientId, String clientName, String note) {
        Map<String, Object> res = new HashMap<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            Map<String, Object> row = rowById(db, pid);
            if (row == null) {
                res.put("ok", false);
                res.put("error", "项目不存在");
                return res;
            }
            String h = ProjectModel.sha256(text);
            if (h.equals(ProjectModel.str(row.get("content_hash")))) {
                res.put("ok", true);
                res.put("unchanged", true);
                res.put("folder", pid);
                res.put("name", ProjectModel.str(row.get("name")));
                res.put("shareRev", (int) ProjectModel.lng(row.get("share_rev")));
                res.put("shared", ProjectModel.bool(row.get("shared")));
                res.put("modified", ProjectModel.lng(row.get("updated_at")));
                db.setTransactionSuccessful();
                return res;
            }
            boolean isShared = ProjectModel.bool(row.get("shared"));
            int srev = (int) ProjectModel.lng(row.get("share_rev"));
            if (isShared && !force) {
                int br = baseRev == null ? -1 : baseRev;
                if (br != srev) {
                    String detail = br >= 0 ? ("基于第 " + br + " 版，共享当前第 " + srev + " 版") : ("缺少基准版本号，共享当前第 " + srev + " 版");
                    log(db, pid, srev, clientId == null || clientId.isEmpty() ? "local" : clientId,
                            clientName == null || clientName.isEmpty() ? "本机" : clientName, "拒绝更新（版本冲突）", detail);
                    res.put("ok", false);
                    res.put("conflict", true);
                    res.put("baseRev", baseRev == null ? JSONObject.NULL : baseRev);
                    res.put("error", "共享项目已被更新到第 " + srev + " 版，请先获取最新版本再保存");
                    res.put("shareRev", srev);
                    res.put("shareUpdatedAt", ProjectModel.lng(row.get("share_updated_at")));
                    res.put("name", ProjectModel.str(row.get("name")));
                    db.setTransactionSuccessful();
                    return res;
                }
            }
            long now = System.currentTimeMillis();
            int newRev = ((int) ProjectModel.lng(row.get("revision"))) + 1;
            long supd = ProjectModel.lng(row.get("share_updated_at"));
            String sby = ProjectModel.str(row.get("share_updated_by"));
            if (isShared) {
                srev += 1;
                supd = now;
                sby = (clientName == null || clientName.isEmpty()) ? "本机" : clientName;
                String act = (clientId != null && !clientId.isEmpty() && !"local".equals(clientId)) ? "远程更新" : "本机更新";
                log(db, pid, srev, clientId == null || clientId.isEmpty() ? "local" : clientId, sby, act, note == null ? "" : note);
            }
            ContentValues cv = new ContentValues();
            cv.put("json", text);
            cv.put("content_hash", h);
            cv.put("updated_at", now);
            cv.put("revision", newRev);
            cv.put("share_rev", srev);
            cv.put("share_updated_at", supd);
            cv.put("share_updated_by", sby);
            db.update("projects", cv, "id=?", new String[]{pid});
            res.put("ok", true);
            res.put("unchanged", false);
            res.put("folder", pid);
            res.put("name", ProjectModel.str(row.get("name")));
            res.put("shareRev", srev);
            res.put("shared", isShared);
            res.put("modified", now);
            res.put("revision", newRev);
            db.setTransactionSuccessful();
        } catch (Exception e) {
            res.put("ok", false);
            res.put("error", String.valueOf(e.getMessage()));
        } finally {
            db.endTransaction();
        }
        return res;
    }

    public synchronized Map<String, Object> setShared(String pid, boolean shared, String clientId, String clientName, String note) {
        Map<String, Object> res = new HashMap<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            Map<String, Object> row = rowById(db, pid);
            if (row == null) {
                res.put("ok", false);
                res.put("error", "项目不存在");
                return res;
            }
            boolean cur = ProjectModel.bool(row.get("shared"));
            int srev = (int) ProjectModel.lng(row.get("share_rev"));
            if (cur == shared) {
                res.put("ok", true);
                res.put("folder", pid);
                res.put("shared", shared);
                res.put("shareRev", srev);
                res.put("shareUpdatedAt", ProjectModel.lng(row.get("share_updated_at")));
                res.put("shareUpdatedBy", ProjectModel.str(row.get("share_updated_by")));
                res.put("unchanged", true);
                db.setTransactionSuccessful();
                return res;
            }
            long now = System.currentTimeMillis();
            srev += 1;
            String sby = clientName == null || clientName.isEmpty() ? "本机" : clientName;
            ContentValues cv = new ContentValues();
            cv.put("shared", shared ? 1 : 0);
            cv.put("share_rev", srev);
            cv.put("share_updated_at", now);
            cv.put("share_updated_by", sby);
            db.update("projects", cv, "id=?", new String[]{pid});
            log(db, pid, srev, clientId == null || clientId.isEmpty() ? "local" : clientId, sby, shared ? "开启共享" : "取消共享", note == null ? "" : note);
            db.setTransactionSuccessful();
            res.put("ok", true);
            res.put("folder", pid);
            res.put("shared", shared);
            res.put("shareRev", srev);
            res.put("shareUpdatedAt", now);
            res.put("shareUpdatedBy", sby);
        } catch (Exception e) {
            res.put("ok", false);
            res.put("error", String.valueOf(e.getMessage()));
        } finally {
            db.endTransaction();
        }
        return res;
    }

    public synchronized Map<String, Object> rename(String pid, String newName) {
        Map<String, Object> res = new HashMap<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            Map<String, Object> row = rowById(db, pid);
            if (row == null) {
                res.put("ok", false);
                res.put("error", "项目不存在");
                return res;
            }
            String uname = uniqueName(db, newName, pid);
            String oldText = readJson(db, pid);
            String text2 = oldText;
            try {
                JSONObject data = new JSONObject(oldText);
                data.put("projectName", uname);
                text2 = data.toString();
            } catch (Exception ignore) {}
            if (uname.equals(ProjectModel.str(row.get("name"))) && text2.equals(oldText)) {
                res.put("ok", true);
                res.put("folder", pid);
                res.put("name", uname);
                res.put("shareRev", (int) ProjectModel.lng(row.get("share_rev")));
                res.put("unchanged", true);
                db.setTransactionSuccessful();
                return res;
            }
            long now = System.currentTimeMillis();
            int srev = (int) ProjectModel.lng(row.get("share_rev"));
            long supd = ProjectModel.lng(row.get("share_updated_at"));
            boolean isShared = ProjectModel.bool(row.get("shared"));
            if (isShared && !text2.equals(oldText)) {
                srev += 1;
                supd = now;
                log(db, pid, srev, "local", "本机", "重命名", "重命名为「" + uname + "」");
            }
            ContentValues cv = new ContentValues();
            cv.put("name", uname);
            cv.put("json", text2);
            cv.put("content_hash", ProjectModel.sha256(text2));
            cv.put("updated_at", now);
            cv.put("revision", ((int) ProjectModel.lng(row.get("revision"))) + 1);
            cv.put("share_rev", srev);
            cv.put("share_updated_at", supd);
            db.update("projects", cv, "id=?", new String[]{pid});
            db.setTransactionSuccessful();
            res.put("ok", true);
            res.put("folder", pid);
            res.put("name", uname);
            res.put("shareRev", srev);
            res.put("shared", isShared);
        } catch (Exception e) {
            res.put("ok", false);
            res.put("error", String.valueOf(e.getMessage()));
        } finally {
            db.endTransaction();
        }
        return res;
    }

    public synchronized Map<String, Object> delete(String pid) {
        Map<String, Object> res = new HashMap<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("projects", "id=?", new String[]{pid});
            db.delete("share_log", "project_id=?", new String[]{pid});
            db.setTransactionSuccessful();
            res.put("ok", true);
        } catch (Exception e) {
            res.put("ok", false);
            res.put("error", String.valueOf(e.getMessage()));
        } finally {
            db.endTransaction();
        }
        return res;
    }

    /* ============================== ShareStore ============================== */

    @Override
    public synchronized List<Map<String, Object>> sharedMeta() {
        List<Map<String, Object>> out = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        Cursor c = db.rawQuery("SELECT " + META_COLS + " FROM projects WHERE shared<>0 ORDER BY updated_at DESC", null);
        try {
            while (c.moveToNext()) {
                Map<String, Object> row = rowFrom(c);
                String pn = ProjectModel.str(row.get("name"));
                String json = readJson(db, ProjectModel.str(row.get("id")));
                try { pn = new JSONObject(json).optString("projectName", pn); } catch (Exception ignore) {}
                Map<String, Object> m = new HashMap<>();
                m.put("id", row.get("id"));
                m.put("name", row.get("name"));
                m.put("projectName", pn);
                m.put("rev", (int) ProjectModel.lng(row.get("share_rev")));
                m.put("updatedAt", ProjectModel.lng(row.get("updated_at")));
                m.put("shareUpdatedAt", ProjectModel.lng(row.get("share_updated_at")));
                m.put("shareUpdatedBy", ProjectModel.str(row.get("share_updated_by")));
                m.put("size", json.length());
                out.add(m);
            }
        } finally {
            c.close();
        }
        return out;
    }

    @Override
    public synchronized Map<String, Object> shareData(String id) {
        SQLiteDatabase db = getReadableDatabase();
        Map<String, Object> row = rowById(db, id);
        if (row == null || !ProjectModel.bool(row.get("shared"))) return null;
        String json = readJson(db, id);
        String pn = ProjectModel.str(row.get("name"));
        try { pn = new JSONObject(json).optString("projectName", pn); } catch (Exception ignore) {}
        Map<String, Object> m = new HashMap<>();
        m.put("id", row.get("id"));
        m.put("name", row.get("name"));
        m.put("projectName", pn);
        m.put("text", json);
        m.put("json", json);
        m.put("rev", (int) ProjectModel.lng(row.get("share_rev")));
        m.put("updatedAt", ProjectModel.lng(row.get("updated_at")));
        m.put("shareUpdatedAt", ProjectModel.lng(row.get("share_updated_at")));
        m.put("shareUpdatedBy", ProjectModel.str(row.get("share_updated_by")));
        m.put("shared", true);
        return m;
    }

    @Override
    public synchronized Map<String, Object> applyShareUpdate(String id, String text, Integer baseRev, String clientId, String clientName, String note, boolean force) {
        Map<String, Object> row = rowById(getReadableDatabase(), id);
        if (row == null) {
            Map<String, Object> res = new HashMap<>();
            res.put("ok", false);
            res.put("error", "共享项目不存在");
            return res;
        }
        if (!ProjectModel.bool(row.get("shared"))) {
            Map<String, Object> res = new HashMap<>();
            res.put("ok", false);
            res.put("error", "该项目未共享");
            return res;
        }
        return save(id, text, baseRev, force, "共享更新",
                clientId == null || clientId.isEmpty() ? "remote" : clientId,
                clientName == null || clientName.isEmpty() ? "局域网" : clientName,
                note == null ? "" : note);
    }

    @Override
    public synchronized List<Map<String, Object>> logs(String id, int limit) {
        List<Map<String, Object>> out = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        Cursor c = db.rawQuery("SELECT id, rev, ts, client_id, client_name, action, note FROM share_log WHERE project_id=? ORDER BY id DESC LIMIT ?",
                new String[]{String.valueOf(id), String.valueOf(limit <= 0 ? 100 : limit)});
        try {
            while (c.moveToNext()) {
                Map<String, Object> m = new HashMap<>();
                m.put("id", c.getLong(0));
                m.put("rev", c.getInt(1));
                m.put("ts", c.getLong(2));
                m.put("client_id", c.getString(3));
                m.put("client_name", c.getString(4));
                m.put("action", c.getString(5));
                m.put("note", c.getString(6));
                out.add(m);
            }
        } finally {
            c.close();
        }
        return out;
    }
}
