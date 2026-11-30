# Gateway 外部对接资料

本目录集中保存**由引擎维护、供外部 Gateway 对接使用的版本化资料**，不是 Gateway 源码，也不是引擎运行时模块。Gateway 版本导入时读取的三份元数据保存在仓库根目录 `gateway/`，与默认导入路径一致；说明文档、参考 Schema 和测试样例保存在本目录，不保留重复副本或符号链接。

目录划分不改变机器可读文件的用途：Gateway 导入根目录元数据，本仓构建和测试仍读取对应的配置、Schema 与 fixtures。

## 1. 内容与事实源

| 文件或目录 | 用途 |
| --- | --- |
| [`gateway/image-version.yaml`](../../../gateway/image-version.yaml) | 引擎 ImageVersion 元数据、请求 Schema 来源和可选 `mcp_ui` 声明 |
| [`request-schema.json`](request-schema.json) | 请求 Schema 参考文件；Gateway 不读取此文件，请求契约来源为仓库 `docs/openapi.yaml` |
| [`gateway/result-summary-schema.json`](../../../gateway/result-summary-schema.json) | 已有结果摘要契约，不等同于安全 MCP 展示模型 |
| [`gateway/constraint-config.yaml`](../../../gateway/constraint-config.yaml) | 约束配置交付文件 |
| [`mcp-result-view-schema.json`](mcp-result-view-schema.json) | 安全 `engine_view` 的 Draft 2020-12 Schema，亦是 View 构建期校验器的输入 |
| [`fixtures/mcp-result-view/`](fixtures/mcp-result-view/) | 合成输入、独立期望投影、语义断言及包装样例；不是业务归档或生产投影实现 |

字段映射和降级语义仍以 [MCP 结果展示契约](../../components/mcp-result-view-contract.md) 为准，页面实现及验收边界见 [独立 MCP Apps 结果查看器](../../components/mcp-app.md)。不在本目录重复维护实现文档。

manifest 的 `request_schema_source.file: docs/openapi.yaml` 相对**引擎仓库根目录**解释，不相对元数据目录；该目录约定本身不改变契约版本、Schema `$id`、字段或求解行为。

## 2. 本仓维护

- `gateway/` 只存放 Gateway 版本导入读取的 `image-version.yaml`、`result-summary-schema.json`、`constraint-config.yaml`；构建、测试和文档分别引用其实际位置。
- [元数据生成 Skill](../../../.agents/skills/vrp0-metadata/SKILL.md) 默认将这三份元数据写入 `gateway/`，将参考 `request-schema.json` 写入 `docs/integrations/gateway/`。
- 生成器仍支持显式 `--output-dir` 指定元数据输出目录，不要为修改目录而重新生成并覆盖已有配置或 Schema。
- 修改 Schema 或 `mcp_ui` 时按[测试说明](../../operations/testing.md#81-独立-mcp-apps-view)重建、校验和回归；仅路径迁移也须确认构建/测试仍能定位资料。
- 请求 Schema 的位置契约保留集中式 `plan.pois` + ID 引用和全内联 POI 两种形式；`plan.pois` 不是全局必填，但三个业务位置字段必填。集中式标准示例由 OpenAPI `RoutePlan` 提供，全内联示例见 [REST API 说明](../../interfaces/api.md#21-地点编码模式)。
- 新版 MCP HTML 只交付 `src/main/resources/META-INF/resources/static/mcp-map-app.html`、`mcp-gantt-app.html` 两份，Map 声明 `render_mode: svg_snapshot_v1`，两份原子交接；不再交付 renderer，也不迁入文档目录。既有 renderer tag 及已发布资源保持原身份，不覆盖历史产物。

## 3. Gateway 导入交接

Gateway 默认从代码库 tag 的 `gateway/` 目录读取元数据，与本仓目录一致。若部署曾覆盖元数据根目录配置，应在 Gateway 侧恢复为：

```text
GATEWAY_CODE_REPOSITORY_METADATA_ROOT=gateway
```

它对应 Gateway 的 `gateway.code-repository.metadata-root`；也可移除覆盖以使用默认值 `gateway`。此项不是引擎侧配置，不应写入引擎 `.env`。

**该配置目前是 Gateway 实例级，而非每个引擎或 tag 独立配置。** 变更前须核对同实例的其他引擎及历史 tag 的目录布局，不能宣称透明兼容。本次目录调整未修改 Gateway 代码、部署配置、已有 tag 或已导入快照；同步目标 tag 必须包含 `gateway/image-version.yaml`，仅移动工作区文件不会改变已发布版本。

Gateway 的 OpenAPI 路径和 HTML 资源读取目录是独立约定，不随元数据目录一起移动。后续同步外部契约 fixtures 快照时，也需更新其来源路径记录。真实 Gateway 发布、地图网络与四宿主联调仍属于未验证项。

本次地点 Schema 说明属于 `1.1.1-alpha-SNAPSHOT` 的新 ImageVersion 契约，使用新 tag `v1.1.1-alpha-SNAPSHOT`。既有 `v1.1.0-alpha-SNAPSHOT` tag 及已导入快照保持不变，禁止移动或覆盖。新 tag 只标识本次版本化源码、Schema 和元数据，不表示新镜像已构建或推送，也不表示 Gateway 已导入或启用新 ImageVersion。

短展示工具名改造使用新版本 `1.1.2-alpha-SNAPSHOT` 和新 tag `v1.1.2-alpha-SNAPSHOT`，仅支持 `gw_map_<ID>` / `gw_gantt_<ID>`，须与适配短名的 Gateway 成套切换。Gradle、OpenAPI 版本和 `gateway/image-version.yaml` 同步更新；既有 tag 不移动或覆盖。源码 tag 推送不表示容器镜像已发布、Gateway 已导入或启用版本，也不表示 Quick 真机卡片渲染已通过。

地图与 Gantt 紧凑布局、路线取景图标及底部说明行清理归入 `1.1.3-alpha-SNAPSHOT`，源码交付使用本地 annotated tag `v1.1.3-alpha-SNAPSHOT`。Gradle、OpenAPI 的 `info.version` 和 `gateway/image-version.yaml` 同步；API 字段、请求/结果 Schema、MCP 公共契约版本及资源声明保持不变。本次不推送提交或 tag，也不发布镜像、部署或导入 Gateway；既有 tag 不移动或覆盖。

服务端 SVG 地图 View、高清与边界/路段交互归入新版本 `1.1.4-alpha-SNAPSHOT`，本地 annotated tag 为 `v1.1.4-alpha-SNAPSHOT`。Gradle、OpenAPI `info.version` 和镜像元数据版本同步，Map/Gantt 两份自包含 HTML 使用新 hash；配套 Gateway `1.1.1-SNAPSHOT` 的 v5/SVG 发布契约，旧 tag/URI 不覆写。本次仅源码提交和本地打 tag，不推送、不构建发布容器、不导入或部署；真实宿主验收仍独立执行。

`1.1.6-alpha-SNAPSHOT` 增加两卡片共享的首次元数据缺失补取，工具名、输入、公共摘要、`_meta.gateway_ui` 和安全模型均保持原契约。Gateway 无需新增 Skill 配置或可执行壳；后续按正常版本流程原子导入两份新 HTML、生成新 hash 并重开卡片。宿主必须提供工具代理能力、可信当前工具身份及原输入，且直接调用返回完整元数据才能恢复展示；Quick 真机兼容仍须验证。该次源码升版按用户确认提交并创建新本地 annotated tag `v1.1.6-alpha-SNAPSHOT`，未推送、发布镜像、导入或部署，详见[组件说明](../../components/mcp-app.md#首次结果缺少元数据时的一次补取)。

`1.1.7-alpha-SNAPSHOT` 修正双层宿主的宽度反馈，并兼容 Gateway 成功摘要中的显式 `display_tool_name`。当宿主未提供工具身份时，卡片可使用经原始任务、版本、View 和工程师核对的该字段补取一次；宿主身份若存在必须一致，完整结果仍执行全部校验。Gateway 需同步交付该摘要字段，两份新 HTML 按正常流程成套导入并使用新 hash。既有摘要若同时缺少工具名、宿主身份及元数据，仍需重新调用原任务展示工具，不从版本号或模型文本猜名。详见同一[补取契约](../../components/mcp-app.md#首次结果缺少元数据时的一次补取)。
