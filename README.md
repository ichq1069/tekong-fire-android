# 特控火调勘查通 · 安卓版 v1.1.0

与电脑端「特控火调勘查通」v3.1.x 同一局域网互通（协议兼容 PC 端 `lan_share.py`：HTTP 48765 / UDP 48766 / 版本乐观锁）。

## 功能

- **项目管理**：本地 SQLite 保存；新建、打开、重命名、删除；导入 / 导出 PC 兼容的 `.fsp` 项目文件。
- **现场记录**：项目基本信息（单位、地址、起火时间、勘查人）、现场备注、火灾时间线（与 PC 时间线格式一致，自动排序）、现场照片（拍照 / 相册，最长边 1600 JPEG 压缩，写入项目 `appMeta.mobile.photos`）。
- **现场草图制作（v1.1.0 新增）**：手机端手绘草图（网格画布、画笔 / 橡皮 / 文字标注、5 种颜色、细 / 中 / 粗、撤销 / 重做 / 清空、导出 PNG），矢量笔迹保存于 `appMeta.mobile.sketches`，可多张管理，回传电脑端后作为绘制平面图 / 方位图与写勘验笔录的参考；记录报告 HTML 自动附带草图图片。
- **现场勘验关键点记录（v1.1.0 新增）**：按类别（起火点 / 烟熏痕迹 / 燃烧痕迹 / 电气线路 / 门窗状态 / 物品位置 / 人员活动 / 其他）+ 位置 / 区域 + 描述记录现场关键事实；支持 **文字输入**、**录音**（原生 MediaRecorder，m4a/AAC，存入项目 `appMeta.mobile.keyPoints[].audio`，列表内可直接试听）与 **语音转文字**（调用手机系统语音识别，识别结果追加到描述中，缺失识别服务时提示改用文字或录音）。支持「生成笔录要点」一键整理为可粘贴到勘验笔录 / 绘图说明的文本，并导出 TXT。
- **图纸预览**：只读复用 PC 端 Canvas 渲染器（`core.js / op3d_icons.js / op3d_render.js / catalog.js / symbols.js / render.js`），在手机上查看平面图 / 方位图，并导出 PNG。
- **局域网对接 PC**：
  - 发现同一 Wi‑Fi 下开启「局域网共享」的电脑，列出其共享项目，导入到本机（生成带 `lanSource` 的副本）；
  - 修改后「上传更新到共享项目」，采用 `baseRev` 乐观锁，冲突返回 409 并提示重新导入，不覆盖他人修改；
  - 查看本机 / 远端共享改动记录；
  - 支持「手动添加设备」（IP 或 IP:端口），应对路由器禁止 UDP 广播。
- **导出给局域网**：
  - **共享项目到局域网**：手机作为 LAN 节点（HTTP 48765 + UDP 48766 信标），PC 端「局域网空间」可自动发现并「导入到本机」；
  - **生成局域网下载链接**：项目 `.fsp` / 记录报告 `.html` / 图纸 `.png` 通过手机临时 HTTP 服务提供下载（`/export/<token>/<文件名>`），同一 Wi‑Fi 的电脑浏览器打开即可下载；`http://<手机IP>:48765/` 为下载与共享项目首页。
- **导出到手机**：通过系统文件保存（SAF）保存 `.fsp` / `.html` 报告 / 图纸 `.png`。

## 不包含（请在电脑端完成）

平面图 / 方位图绘制编辑、火灾损失统计表编辑与折算、询问 / 勘验笔录排版与 Word/PDF 导出、视频分析（ONNX）。安卓端可预览图纸、查看统计摘要，并把时间线 / 照片 / 备注 / 现场草图 / 勘验关键点（含语音）等修改随项目回传电脑端，作为电脑端正式绘图与笔录的数据支撑。

## 目录

- `android/`：Gradle 工程（Java，minSdk 24，targetSdk 34）
  - `app/src/main/java/com/ichq1069/tekongfire/`：`MainActivity`、`AppApi`、`LocalApiServer`、`SqliteStore`、`LanShareService`、`ProjectModel`、`AppPrefs`
  - `app/src/main/assets/www/`：移动端 Web UI（`index.html`、`styles.css`、`app.js`、`viewer.html`，`js/` 为 PC 渲染器只读拷贝）
- `tools/jvmtest/ProtocolTest.java`：纯 Java 协议自测（HTTP 接口、乐观锁、导出下载、客户端发现/拉取/推送），CI 构建前执行。
- `.github/workflows/build-apk.yml`：GitHub Actions 构建 APK 并上传 artifact。

## 本地构建

需要 JDK 17 + Android SDK（compileSdk 34）。仓库已含 Gradle 配置（AGP 8.4.0，Gradle 8.7）：

```bash
gradle -p android :app:assembleRelease
# 产物：android/app/build/outputs/apk/release/app-release.apk（未配置 keystore 时回退 debug 签名）
```

配置发布签名（环境变量）：`ANDROID_KEYSTORE_FILE`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。

## 局域网协议兼容清单（对应 PC `lan_share.py`）

| 接口 | 说明 |
|---|---|
| `GET /api/ping` | `{ok, app:"tekong-fire-investigate", version, peerId, peerName, port}` |
| `GET /api/shares` | 共享项目摘要列表（`id,name,projectName,rev,updatedAt,shareUpdatedAt,shareUpdatedBy,size`） |
| `GET /api/share/<id>` | 项目 JSON（`text`）与版本信息；未共享返回 404 |
| `GET /api/share/<id>/log` | 改动日志（`action,rev,ts,client_id,client_name,note`） |
| `POST /api/share/<id>/update` | `{text,baseRev,clientId,clientName,note}`；乐观锁冲突返回 409 |
| UDP 48766 广播 | `{app:"tekong-fire-investigate", v, peerId, peerName, port, shares}`，每 2 秒；12 秒无信标过期 |
| `GET /export/<token>/<文件名>` | 「导出给局域网」临时下载（本安卓版扩展，不影响 PC 兼容） |
| `GET /` | 局域网下载 / 共享项目说明页（本安卓版扩展） |

## 隐私

- 应用自身不连接互联网；Web UI 只访问 `127.0.0.1` 本机回环接口（随机 token 校验）。
- 局域网共享服务默认关闭；开启后仅在同一局域网监听 48765/48766，关闭即停止。
- 麦克风权限：仅在关键点录制的首次点击时由系统弹窗申请（`RECORD_AUDIO`）；录音文件保存在项目 JSON 内，随 `.fsp` / 局域网共享传递，不上传互联网。
- 语音转文字：调用手机已安装的系统语音识别服务（`RecognizerIntent`）；若设备没有可用识别服务，会提示改用文字输入或录音。
- 不包含任何硬编码密钥。
