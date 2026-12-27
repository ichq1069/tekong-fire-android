package com.ichq1069.tekongfire;

import java.util.List;
import java.util.Map;

/** 局域网共享服务访问项目存储的抽象接口（Android SQLite 与 JVM 测试各自实现）。 */
public interface ShareStore {
    /** 共享项目摘要列表，字段与 PC 端 lan_share.py shared_meta() 保持一致。 */
    List<Map<String, Object>> sharedMeta();

    /** 读取共享项目；未共享或不存在返回 null。字段：id,name,name,text,rev,updatedAt,shareUpdatedAt,shareUpdatedBy,projectName,shared */
    Map<String, Object> shareData(String id);

    /** 乐观锁更新共享项目，返回值与 PC 端 database.apply_share_update 一致。 */
    Map<String, Object> applyShareUpdate(String id, String text, Integer baseRev, String clientId, String clientName, String note, boolean force);

    /** 共享改动日志（按 id 倒序）。 */
    List<Map<String, Object>> logs(String id, int limit);
}
