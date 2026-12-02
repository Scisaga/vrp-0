# 测试说明

## 2026-11-11 地图标记 1.1.8-alpha-SNAPSHOT 交付验证

从本轮暂存树导出隔离候选执行 `./gradlew --offline allStableTest quarkusBuild` 通过：142 项单元、81 项应用测试，失败、错误和跳过均为 0；版本契约断言与 Gradle、发布 OpenAPI、Gateway 镜像元数据一致。最终 JAR 内两份 MCP HTML 与已验证产物逐字节一致，不含 renderer、旧单页或 `static/node_modules`。升版后确定性校验、17 项 Python 展示契约和 4 项元数据目录契约通过，页面源码与此前 220 项 Node、163 项浏览器通过时一致。仅本地提交及新 tag，真实宿主与后续交付仍按[部署说明](deployment.md#2026-11-11-地图标记源码升版交付)独立验收；Gateway 本轮只同步文档，不重复运行其 JVM 测试。

## 1. 文档目的与边界

本文负责当前 Gradle 测试任务、测试分层、Fixture、文件隔离、外部地图测试、求解器测试、页面测试和完成标准。

本文不逐项维护每个测试方法的覆盖状态；当前清单与缺口以[测试覆盖清单](../testing/coverage-inventory.md)为准，也不把清单中的建议缺口自动提升为产品需求。

## 2. 测试分层

| 层级 | 位置或标签 | 负责内容 | 默认门禁 |
| --- | --- | --- | --- |
| Unit | `src/test/java/unit`，无特殊标签 | 纯逻辑、领域模型、约束、序列化、存储路径等 | 是 |
| App | `src/test/java/app`，`@Tag("app")` | 进程内 Quarkus、Repository、REST、MCP 和门面流程 | 是 |
| External | `src/test/java/integration`，`@Tag("external")` | 真实地图服务和远程服务调用 | 否，显式启用 |
| Manual | `src/test/java/manual`，`@Tag("manual")` | 人工运行脚本、报表和观察性样例 | 否 |
| Script | `scripts/tests` | 本地开发运维脚本的环境隔离、进程生命周期，以及 MCP 结果展示离线契约 | 按相关脚本或契约改动运行 |
| Static UI | `src/main/resources/META-INF/resources/static/tests` | 页面逻辑、布局契约、地图上下文和 i18n | 按前端改动运行 |
| MCP Apps UI | `src/test/mcp-ui` | 独立 View 的模型/桥/地图/构建 Node 测试与隔离浏览器中的模拟宿主测试 | 按 MCP View 改动运行；CI `static-ui` job 单独执行 |

## 3. Gradle 任务

```bash
# 稳定单元测试；排除 app、external、manual
./gradlew test

# 进程内 Quarkus 应用测试
./gradlew appTest

# 聚合稳定单元与应用测试
./gradlew allStableTest

# 与 allStableTest 一起作为 check 的一部分
./gradlew check

# 聚合稳定测试的 JaCoCo HTML/XML 报告
./gradlew jacocoStableTestReport
```

所有 JVM 测试统一使用 JUnit Platform、UTF-8、Quarkus 日志管理器和最大 4 GiB 堆。`integrationTest` 是 `externalTest` 的兼容别名，不是另一套测试层级。

## 4. Fixture 与文件隔离

矩阵请求优化的离线回归包括 `HttpRequesterTest`、`MatrixTransitLookupTest`、`GeoUtilRoutingTest`、`MapTransportTest` 和既有 HERE、AMap、GeoUtil 单元测试。HTTP 用例只访问本地临时端口；并发用例使用有界同步屏障，不以真实图商响应速度作为断言。覆盖连接复用、请求隔离、显式重定向、原有限流配额路径、有向键、同时请求合并、失败重试、中断释放、构建间隔离和配置并发 8/16。AMap 的旧缓存命中、过期和估算值复用保持现状；合成 30 单、8 人、13 地点的 HERE 用例验证无失败重试时非零有向对首次加载不超过 156 次。离线通过仅证明请求合并与并发行为，镜像和真实求解耗时需分别验证。

* 可重复使用的测试输入放在 `src/test/resources/fixtures/`，场景样例放在其 `scenarios/` 子目录。
* 公开演示场景可以从仓库 `scenarios/` 读取，但测试不得修改源 Fixture。
* test profile 将场景和任务仓库指向 `build/test-data/scenarios/` 与 `build/test-data/solver_jobs/`。
* 测试在开始和结束时清理自己创建的数据，不依赖执行顺序，不读取开发环境的 `data/`。
* 测试所需 token 或地图配置使用测试值、环境变量或临时配置文件，不能写入仓库。
* Gradle 的 `test`、`appTest` 默认固定选择高德（AMAP），使用合成 AMap key 保持本地曼哈顿矩阵前置校验有效，同时通过测试专用的位置补全替身隔离地理编码；HERE 默认使用不可用占位 key，关闭其远程矩阵和地址解析服务回退。不得继承开发 `.env` 或 shell 中的真实图商接入设置。地图上下文等专项 App 测试可通过既有 `QuarkusTestProfile` 显式使用合成配置，不发起真实请求。`externalTest`、`manualTest` 及应用打包/运行不启用该替身，不受稳定测试隔离设置影响；真实位置补全逻辑继续由其独立 Unit Fixture 覆盖。
* `StableMapConfigurationTest` 检查默认稳定 App 测试的 AMAP 选择、合成 key、本地矩阵前置条件、HERE 不可用及位置补全替身已启用；使用合成的 HERE/AMAP shell 配置执行时仍须通过。场景导入与后续资源不存在断言不应因地图网络超时或未结束的导入请求相互污染，不通过增加超时或跳过测试处理。
* 指标采样测试的合成 Gauge 状态在注册表生命周期内须保留强引用，避免临时数值对象被 GC 回收后变为非有限值而产生偶发失败；仅调整 Fixture 生命周期，不改变生产指标的读取逻辑或得分断言。

### 4.1 MCP 结果展示离线契约

Issue #183 的独立契约样例放在 `docs/integrations/gateway/fixtures/mcp-result-view/`，使用人工合成数据，不读取真实任务归档、开发环境数据、Gateway 服务或地图服务。字段设计与外部对接边界见 [MCP 结果展示投影契约](../components/mcp-result-view-contract.md)。该目录不改变上述 JVM Fixture 约定。

运行前安装 `scripts/tests/requirements-mcp-contract.txt` 中锁定的 `jsonschema==4.10.3`。推荐使用仓库外的临时虚拟环境：

```bash
MCP_CONTRACT_VENV="$(mktemp -d /tmp/vrp0-mcp-contract.XXXXXX)"
python3 -m venv "$MCP_CONTRACT_VENV"
. "$MCP_CONTRACT_VENV/bin/activate"
python -m pip install -r scripts/tests/requirements-mcp-contract.txt
python -B -m unittest discover -s scripts/tests -p 'test_mcp_result_view_contract.py' -v
deactivate
```

测试分三层：标准 Draft 2020-12 JSON Schema 校验、跨字段语义校验、原始引擎结果到人工编写期望投影的 golden mapping。`scripts/tests/mcp_result_view_support.py` 是 **test-only reference projector**，只帮助验证契约，不是 Gateway 生产投影实现；期望结果不能由同一 projector 自动生成后再与自身比较。

修改 Schema、映射规则、参考 projector 或此目录 Fixture 时运行上述命令。CI 中独立的 `mcp-result-view-contract` job 执行相同命令；该测试不加入 JVM 默认稳定门禁，不修改 REST/OpenAPI 或旧结果摘要契约。**离线契约本身不执行页面**；独立 View 的 Node/模拟浏览器验证另见 §8.1，两者不能互相替代。通过其中任一组测试均不表示 Gateway 生产投影、导入、鉴权、真实地图网络或四个真实宿主联调通过，未执行的外部验证须标为“未验证”。

### 4.2 Gateway 元数据目录

`scripts/tests/test_gateway_metadata_layout.py` 验证根目录 `gateway/` 仅包含 Gateway 导入的三份元数据，参考 Schema、说明和 fixtures 留在 `docs/integrations/gateway/`。测试在临时目录验证默认输出、显式 `--output-dir`、指定 `HERE` 时生成的图商列表和未知图商参数的拒绝行为。该测试同时断言地点字段必填、`plan.pois` 保持条件可选、POI ID/对象双形式、集中式示例引用闭合，以及仓库参考 Schema 与生成器输出一致。

```bash
python3 -B -m unittest discover -s scripts/tests -p 'test_gateway_metadata_layout.py' -v
```

## 5. 求解器测试

### 5.1 约束

`RoutePlanConstraintProviderTest` 使用 OptaPlanner 测试支持验证约束惩罚。修改约束时至少检查：

* 触发条件产生正确分数级别和数量级；
* 不触发条件不产生惩罚；
* 未指派、空引用和边界时间不会导致异常；
* 约束默认权重为零时，不把存在性测试写成默认启用行为。

### 5.2 规划链和派生变量

Agent/Ticket 链变化需要覆盖到达时间级联、取消指派、pinned 行为和矩阵传播。领域对象初始化、虚拟 Agent、原始指派和结果应用应尽量在 Unit 层验证。

道路后处理回归须使用离线图商替身，覆盖矩阵句柄被替换、非对称行驶时间、带等待的后续工单、pinned 工单、返程及 `draw_route` 的两个分支。断言输出行驶时间与到达/离开时间链一致，且最终评分反映真实时间窗冲突，不恢复后处理前的旧分数。实际 HERE 和 Gateway 收费任务另行显式验证，不以替身测试作为真实求解证据。

### 5.3 异步任务

在 App 层覆盖创建、状态轮询、严格更优解写入、完成、终止、重复启动、删除限制、应用结果和重启状态重置。测试等待异步任务时使用有上限的轮询，不使用无界 sleep。

## 6. Repository、REST 与 MCP

* Repository 测试覆盖当前场景、任务历史、最新指针、矩阵拆分、状态重置和删除。
* REST 测试同时断言 HTTP 状态与稳定业务错误，不只检查返回文本。
* API 或模型变化时同步更新 OpenAPI 注解和 `docs/openapi.yaml`，并增加字段或响应契约断言。
* `OpenApiLocationContractTest` 同时检查运行时 `/q/openapi` 与已发布 `docs/openapi.yaml` 的地点 required、字符串/内联双形式、条件说明、集中式示例和版本，并校验 Gateway 镜像元数据版本与运行时版本一致，防止版本或发布契约漂移。
* MCP 测试覆盖 Bearer Token、Origin、预检、初始化、Tool 列表、Tool 调用，以及与 REST 状态一致性。
* 大对象响应测试应确认任务查询和回调不携带矩阵，矩阵专用接口仍可工作；启动和终止响应按当前实现单独断言。

## 7. 外部地图测试

External 测试默认跳过。只有明确需要真实联调，并已准备受限密钥时才运行：

```bash
VRP_EXTERNAL_TESTS=true ./gradlew externalTest
# 或
./gradlew externalTest -Dvrp.external.enabled=true
```

规则：

* 使用 `ExternalTestSupport.requireExternalTestsEnabled()` 保护真实调用。
* 请求规模必须小且次数明确；HERE Matrix 现有联调只使用 `1×3` 和 `2×3` 小矩阵。
* 不把真实业务地址、密钥或完整外部响应写入测试报告和日志。
* 外部限流、网络波动或服务不可用不能影响默认稳定门禁。

## 8. 静态页面测试

静态资源位于 `src/main/resources/META-INF/resources/static/`。首次运行先在该目录安装锁定依赖：

```bash
npm ci
```

根据改动运行对应脚本，例如：

```bash
npm run test:score-progress
npm run test:datetime24
npm run test:solver-job-list
npm run test:solver-job-detail-layout
npm run test:solver-job-gantt
npm run test:solver-job-map-layout
npm run test:scenario-solve
npm run test:i18n
npm run test:i18n-ui
```

修改 Scenario Web Component 的页面、模块或样式时，还需执行：

```bash
npm run sync:vendor
npm run build:css
npm run build:host-dependencies
npm run build:scenario
npm run verify:scenario
```

页面测试应覆盖加载、空状态、错误、按钮可用条件、双语文案和关键布局契约；不以像素级截图替代业务断言。

场景导入测试还应覆盖：车辆燃料/油耗/每日成本缺失时界面留空且请求省略字段。

### Gateway 任务图商切换回归（Gateway #80）

运行 `npx playwright test tests/map-provider-switch.spec.mjs --workers=1`。浏览器用明确的 SDK 替身隔离外部网络，覆盖 HERE → AMAP 与 AMAP → HERE 的反复切换、组件模块重新加载、原生 AMAP 脚本仅加载一次，以及打开 AMAP 后已有 HERE 地图的信息窗仍使用自身 SDK。替身只验证 SDK 选择和构造器归属，不代表真实底图验收。

2026-11-06：新增 3 项无头 Chromium 回归通过，修复前 3 项均失败；静态 Node 全部 110 项和 Scenario 构建/交付校验通过。既有双语/页面浏览器测试 20 项中 19 项通过，布局密度测试失败，修复前源码的独立副本也存在该测试失败，未修改无关页面或弱化断言。无头验证复用主机已安装的 Chromium，通过临时配置指定路径；未更改项目依赖或浏览器默认配置。

另以真实 Gateway 页面壳、Alpine、Host Runtime 与候选 `scenario.html` 在隔离回环服务中挂载，合成任务和会话连续执行 HERE → AMAP → HERE → AMAP，任务图商、Host 配置与实际地图 SDK 始终一致，无页面脚本异常。另直接加载两家真实 SDK 并创建地图及 Marker；HERE 的矢量瓦片请求存在网络失败，完整底图未验收。此验证不访问业务库、不创建求解任务，也未创建临时账号；不代表已发布 ImageVersion、线上登录任务或生产底图验收。初次前端验证阶段未运行 JVM 测试；版本交付追加的稳定测试结果见下。候选产物尚未导入 Gateway。

升版交付阶段（`1.1.5-alpha-SNAPSHOT`）另在只包含本次修复的独立目录执行 `allStableTest quarkusBuild`：138 项单元和 77 项应用测试全部通过，失败、错误和跳过均为 0；版本契约覆盖运行时 OpenAPI、已发布 OpenAPI 与 Gateway 元数据一致。110 项静态 Node、3 项图商切换浏览器、4 项元数据目录测试及 Scenario / MCP 产物校验再次通过。最终 JAR 的 Scenario、Map、Gantt 三份 HTML 与候选逐字节一致，MCP Map/Gantt 保持基线字节且无静态 node_modules。此阶段只交付源码提交与新 annotated tag，不包含容器发布、ImageVersion 导入、native 构建或部署。

### 8.1 独立 MCP Apps View

2026-11-12 本轮开发 SNAPSHOT 提交前验证：从暂存树导出隔离候选执行 `allStableTest quarkusBuild` 通过，142 项单元和 81 项应用测试均无失败、错误或跳过；完整 182 项串行 Playwright 一次通过，覆盖地图、同点底座、虚拟工程师和完整 Gantt。两份 MCP HTML 确定性校验通过，最终 JAR 内页面与已验证产物逐字节一致，不含旧单页、renderer 或 static/node_modules。此前本候选的 220 项 Node 和 17 项 Python 契约通过，提交前确认源码及产物字节一致。Gateway 本轮仅同步配套文档，未运行其 JVM 测试；甘特图名称列布局未改，真实宿主及后续部署仍独立验收。本记录取代此前候选阶段“未运行 JVM/未提交”的当前交付状态说明。

地图隐藏虚拟工程师回归须同时覆盖会话和大屏的筛选选项、全部数量、工程师对象列表与起点/回放/姓名，保留类型未知工程师；验证虚拟初始选择及当前选中对象更新为虚拟后的选择清理，保留未安排工单的中性点位、列表和详情，并检查详情不泄出虚拟姓名；全部为虚拟时人数为 0，未知集合不显示为已知空集合。保持无额外网络、既有业务归属及 Gantt 回归。

2026-11-12 地图隐藏虚拟工程师本地验证：两份 MCP HTML 重建及确定性校验、220 项 Node、31 项串行浏览器（含新增 5 项隐藏虚拟工程师、筛选及既有 Gantt 布局）与 17 项 Python 展示契约通过。使用既有经授权读取的 11 月 6 日真实任务在实际 HTML 本地验证：原 7 个工程师对象含 1 个虚拟对象，筛选显示“全部工程师 · 6”，全屏工程师列表为 6 人，无额外网络请求；实际截图和真实数据仅存忽略的预览目录。甘特图列宽本轮仅分析建议，现有布局未改：同日合成样例实测 244px，跨多日样例可撑至 280px。此轮未运行 JVM 测试、发布或真实 GPT/Quick 宿主验收。

同点合并框使用生产 SVG 绘制顺序验证原位圆点、旁侧紧凑合并框、路线避让、边界内布局及人形与工单的独立点击和键盘目标。覆盖固定尺寸、同起点人数列表、筛选拆分及原顺序恢复、缩放和平移、尺寸、全屏、回放及实例清理。Map 全屏图标覆盖两种模式、两种语言、可访问名称和窄屏布局。合成数据进入自动化，真实任务在忽略的本地预览目录验证。

2026-11-12 无连线同点底座本地验证：两份 MCP HTML 重建及确定性校验、220 项 Node 与 17 项 Python 展示契约通过。完整 177 项串行浏览器回归首轮 171 项通过；6 项旧回放居中断言按已确认的并排规则更新后，工程师专项 12 项复测全部通过，覆盖全部 177 项现有用例；其中新增 14 项底座回归，保留完整工单与 Gantt 测试。另用经授权读取的 11 月 6 日真实高德任务、生产 Java 投影及原 SVG 底图消费实际 HTML，本地显示 4 个独立人形和 1 个双人标记，24 个工单锚点与原 SVG 逐一一致，10 次原生点击验证工程师、名单和工单入口，无外部地图请求。截图及真实任务数据只放在忽略的预览目录。此轮仅修改页面及配套文档，未运行 JVM 测试或真实 GPT/Quick 宿主验收，未升版或发布。

短展示工具名验收覆盖 `gw_map_<32位ID>` / `gw_gantt_<32位ID>` 的初始化、刷新、视图与版本匹配，以及对旧名和非法后缀的拒绝。断言原始长度 39 / 41、当前 Quick 前缀下长度 51 / 53；名称缩短不改变投影 golden。Python 交接样例与 Gateway 快照联动更新工具名及相应来源指纹。Quick 真实客户端的工具调用成功与卡片渲染成功必须分别记录；没有真机测试时仍标记未验证。

场景结果卡按 `planly.solver_jobs.get_route_map_card` 和 `planly.solver_jobs.get_gantt_card` 验证场景版本绑定、首次缺少元数据时的补取与同名刷新。路线图在卡片内切换工程师，刷新请求只发送 `job_id`。

源码和构建边界见[独立 MCP Apps 查看器](../components/mcp-app.md)，测试位于 `src/test/mcp-ui/`，不复用官网页面测试作为替代验收。运行目录仍为 `src/main/resources/META-INF/resources/static/`。

```bash
npm ci --include=dev
npx playwright install --with-deps chromium
npm run build:mcp-app
npm run verify:mcp-app
npm run test:mcp-unit
npm run test:mcp-ui
```

Node 测试需要可执行的 `python3`：模型 fixture helper 以 `python3 -B` 从已有人工编写的 canonical goldens 和测试参考分析导出数据，使用 Python 标准库，不调用 projector 生成期望值。§4.1 的完整 Python Schema 测试仍须独立安装其锁定依赖并运行。缺工具或依赖应明确失败，不静默跳过校验。

验证职责分开：

| 层次 | 主要职责 |
| --- | --- |
| 模型 Node | 人工 fixtures 与 Python 分析 parity；不变异、`null`/空集合、完整 ID、双向归属、标量语义、业务时区轴、回放资格、阶段边界、吸附原折线、跨经度与合成大向量 |
| View 桥 Node | 官方 SDK 边界替身；先注册处理器再连接、结果身份、白名单错误映射、只读工具名、Map/Gantt 固定工具与输入边界、显式刷新、`ui/message`、输入/通知竞态、取消、显示模式与 teardown |
| 地图 Node | SVG context/投影/元素映射、历史坐标、原段位/真实几何、颜色与原回放、缺失和超限语义；旧 renderer 源码仅作历史实现，不进入新版产物 |
| 构建 Node 与产物校验 | render_mode、Map/Gantt 两份 HTML、4 MiB 上限、自包含/确定性、Ajv standalone、SDK 2.0.0/共享 Zod/jitless、无旧 renderer 与网络 adapter 依赖 |
| 模拟浏览器 | 真实构建 HTML 与官方 SDK，在 opaque-origin sandbox、禁止 connect/frame/Worker/eval 的 CSP 下验证 SVG 白名单、PNG/JPEG data 图片、恶意载荷、署名、映射点击、筛选/取景/缩放/平移/回放/全屏、零外部请求、双卡片隔离及完整 Gantt 回归 |

会话地图和甘特图用实际构建的页面检查明暗主题、单层描边与全屏切换。地图检查 3:2 画布贴齐边框内侧，路线与点位分色保留，选中或键盘聚焦路线时沿线显示主题绿。甘特图检查所有默认服务带与图例蓝色一致，选中阶段有可见反馈。

合成宿主仅通过拦截提供 HTML 和已鉴权工具结果；未知浏览器请求一律失败。新版 Map 无嵌套 renderer，不使用图商 SDK 替身，不读取开发数据/真实密钥。真实图商与四宿主单列验收；内嵌图片是否获目标 CSP 允许须实际验证。

地图与甘特图互查使用真实打包页面和延迟回执的模拟宿主。核对中英文文本包含完整任务编号、发送时防重、接受或拒绝后恢复按钮、可复制的失败回复和新输入忽略旧回执。两方向均通过 `ui/message` 发起请求，当前视图保留工程师筛选等本地状态。

会话地图在宽屏、窄屏与中英文下检查排程、取景和全屏从左到右排列，且排程入口与两枚地图控制图标留有间距。发送中和宿主拒绝后工具栏维持单行，可复制的失败反馈放在工具栏和画布之间。切换全屏后排程入口及其反馈位于底部。

首次元数据补取回归须覆盖两卡片的完整首包零额外调用、仅缺失元数据时使用明确工具和原入参的一次调用、重复通知及再次缺失不循环、能力/身份不足与业务错误不调用。新增摘要路由须验证缺少可选宿主 `toolInfo` 时按 Gateway 显式原始工具名补取、宿主存在时交叉核对、非法/写工具/跨 View/跨版本/带前缀名称拒绝，以及旧摘要和宿主均无身份时安全降级；不能从版本推导名称。Node 另覆盖握手时序、新输入/取消/销毁、工具绑定变化、后续通知压过晚到补取及超时/拒绝的安全降级。浏览器必须消费实际构建 HTML 与官方 SDK，不用测试替身直接写入页面状态。该回归不替代 Quick 真机验证。

Map 会话布局在所有可用宽度统一保持 3:2、工具栏单行、顶部姓名及路线色标筛选和无横向溢出，底部无独立人名区或占位。覆盖 320/375/444/672/700/701/760/920px、中英文、长工程师名称及全屏切换：筛选、取景和全屏按钮中心同行且不重叠，选项完整、提示不越界，窄屏内容下方不因最小高度留下空白。全屏仍填满剩余高度。宿主尺寸通知不能形成宽度或高度反馈；两卡片仅上报内容高度。双层 iframe 模拟宿主须实际应用通知中的宽高，并在代理层强制纵向滚动条，检查连续尺寸通知、窗口缩放及重新挂载后外层 iframe 仍填满容器且图表可见；不能用忽略宽度的测试宿主替代此回归。resize/全屏保留选择和视窗。适配路线按当前过滤内容与标签留白，本地缩放/平移仅操作全任务快照范围，不请求新底图。署名独立固定可见，不被筛选、缩放或回放隐藏。

Map 工程师筛选合并回归覆盖色标与路线一致、完整姓名与业务日期、全部及单工程师切换、明确虚拟工程师隐藏、类型未知工程师保留、长姓名和同名日期、键盘方向/首尾/按姓名定位与确认/取消/Tab、外部点击及焦点恢复。验证 320px、中英文、明暗主题、全屏、200 工程师有界列表、连续结果更新和双卡片隔离；浮层不改变卡片高度，不越出 iframe，模式切换、隐藏、权限失效与销毁后关闭并清理监听。原地图告警可见且失效时清空，底部不保留人名区或空白。

Map 工程师人形与同起点汇总回归须验证固定 22px/26px、32px 点击区、路线配色、坐标与姓名标签、长姓名及同名日期、中英文及明暗、320/672/920px 和 DPR 1/2。覆盖悬停/焦点/选中标签、Escape、仅精确同坐标汇总、过滤后的重新计数、列表鼠标及键盘选择与焦点返回、窄屏有界滚动和卡片高度稳定；缩放/平移/resize/模式、外部点击/失焦/隐藏关闭，回放人形移动与静态起点隐藏/恢复、播放不中断、权限与任务更新清理和双卡片销毁隔离。不得依赖源码断言替代渲染及实际交互。

Map 工单圆点须验证实际屏幕外径、字号、白边和透明点击区：普通 22px、选中 26px、白边 1.5px、常规序号 11px、点击区 32px。覆盖 320/672/920px、DPR 1/2、会话/全屏、缩放/平移/取景、筛选和 resize，保证中心贴合投影位置、长序号完整、颜色保留、键盘及可见圆点外的点击联动有效；重复取景不得出现尺寸反馈漂移，双卡片和销毁保持隔离。安全 SVG 白名单及原 Gantt 回归继续通过。

Map 会话、全屏、筛选及语言和主题切换后均不得出现底部只读说明行或占位。会话画布贴齐卡片底边，排程入口正常发送只读查看意图。全屏继续验证底部排程入口和规划回放提示。

Map 路线取景图标回归检查图标在初始化、筛选及语言/主题切换后保留，按钮没有可见文字且可访问名称正确；悬浮/键盘聚焦显示本地化提示，提示可悬浮、Escape 可关闭并在重新触发后恢复。点击及 Enter 只触发已有适配，保留工程师筛选、不请求业务工具；地图未就绪仍禁用。窄屏及全屏提示不得产生横向溢出或被画布裁剪，销毁后不残留提示监听。

Gantt 回归使用实际构建的卡片检查带内地点与街道缩写、窄带能显示的完整字符、首字符放不下时留空及零时长点，核对服务、行程和等待的真实宽度及三种形状。测量桌面与触屏的色带净距和点选区域，检查跨行刻度参考线和服务提示的键盘操作、关闭与重绘。会话中重复日期和阶段标注收起，鼠标、触摸及键盘均可选择阶段，在图下读取地址、起止时刻、时长并展开工单详情。验证宽卡片可展示完整时间轴、窄屏局部滚动、自然收缩与多行滚动、双语、深色及全屏详细标注。继续检查缺失时间、虚拟工程师、长地址和零地图请求。

执行范围回归覆盖同班次不同完成时间、引擎提供的含返程完成时间、完成时间缺失时回退有效阶段结束、提前服务、班次开始缺失、无效完成时间、无工单/无真实阶段的 `-`、零长度阶段不回退完整班次、原页面范围优先级对照、同日/次日/跨月/多日、日期未知、双语和时区不变。不得根据时长补算工单缺失时间，也不新增返程条。会话同日只在表头显示一次日期，日期混合或未知时逐行显示；长范围换行可读，全屏日期与范围保持同行；班次起止仍可在会话及全屏详情查看。表头和各行左列保持对齐，语言、结果通知、工程师筛选和全屏切换后重新检查布局。

甘特图工具栏验证桌面和窄屏的筛选、全屏操作及可访问名称，核对图例在会话底栏、全屏图上方。未选或清除选择时详情收起，切回全部工程师可恢复总览。

父页 SDK 安全回归在最终 Map/Gantt HTML 的应用脚本之前，用 parser 执行的测试脚本监测 `Function` / `eval` 调用和 CSP 动态求值违规，覆盖初始化、通知及 teardown，要求调用次数为零；进入 renderer 的 DevTools 操作不计入父页监测，因为调试器本身可能使用页面 `eval`。独立负向控制验证监测能发现被 `catch` 吞掉的探测。Renderer 的 `unsafe-eval` / WASM / blob Worker 只按其独立 CSP 验证；第一方 renderer 源码仍须通过静态无动态编译检查。

模拟测试使用 `playwright.config.mjs`，失败 trace/截图在 `/tmp/vrp0-mcp-ui-playwright`；只写隔离测试产物，不向产品添加调试 wire。修改源码、模板、样式、Schema、依赖或 manifest 后都须重建两份 HTML 并验证确定性；CI 检查两份产物未过期，旧 renderer 必须不存在。原网页未变时不重建 Scenario；共享展示层改变时仍按原规则回归。

实际执行数量记录在[组件验证记录](../components/mcp-app.md#6-验证与交付)或报告。模拟宿主/合成底图通过不等于真实图商或四宿主验收。

#### 显式启用真实 Gateway SVG 联调

`src/test/mcp-ui/real-sdk-check.mjs` 文件名保留历史兼容，但内部只验证 SVG。它不进入默认测试；使用调用方的本地模拟宿主、私有 PAT 和指定任务，只读调用真实 Gateway，核对已发布 Map HTML、空 frame 权限、SVG/context/署名、全屏和销毁，并断言浏览器无第三方地图请求。不注入 key、不放宽 CSP，不证明四个真实客户端兼容。

```bash
MCP_REAL_SVG=1 MCP_PREVIEW_DIR=/absolute/path/to/mcp-live-preview \
MCP_REAL_JOB_ID='<job-id>' node src/test/mcp-ui/real-sdk-check.mjs
```

脱敏报告与截图默认位于 `/tmp/vrp0-mcp-real-sdk`，不得提交真实任务截图、PAT 或服务端图商配置。Java 合成信封可另用 `MCP_SVG_INTEROP_FILE` 指向隔离文件运行 `node src/test/mcp-ui/interop-check.mjs`；该脚本只验证跨仓生产/消费链，合成底图不是真实图商验收。

## 9. 完成标准

1536 JPEG 增量覆盖 PNG/JPEG 的真实解码、1×/1.5×/2× 与 DPR 1/2 的缩放及边界，未知倍率/不同比例的拒绝，以及既有筛选、点位/路线、取景、resize/全屏、回放和多卡片隔离；完整回归 Gantt，验证零地图子 iframe/图商请求。跨仓验证 Gateway 按 1536 JPEG 出图且逻辑投影和矢量内容不变，不新增图片档声明或版本分流。Java 实际编码后的完整结果体积与真实 GPT 展示分开记录，不用 Python 体积实验或模拟宿主替代真机验收。

* 纯后端行为变更：相关定向测试通过，`./gradlew allStableTest` 通过。
* REST/MCP 变更：契约、拒绝路径、鉴权或状态一致性测试通过。
* 求解变更：约束或生命周期测试覆盖触发与边界路径。
* 本地开发脚本变更：运行 `scripts/tests` 下对应的 Shell 回归测试。
* 页面变更：相关 Node/Playwright 测试和组件校验通过。
* 独立 MCP Apps 变更：按受影响范围运行 Python 契约、MCP Node、构建/产物校验及模拟浏览器测试；涉及共享工具链时同时回归旧 UI。真实 Gateway/图商/四宿主结果单列，不用模拟结果宣称生产 UI ready。
* 外部能力变更：稳定测试使用替身或纯逻辑测试；真实联调结果单独说明。
* 纯文档变更：Markdown 链接、标题、术语和 `git diff --check` 通过，不强制运行代码测试。
* 实际覆盖变化后更新[测试覆盖清单](../testing/coverage-inventory.md)。

## 10. 非目标

本文不设定新的覆盖率阈值、不要求默认运行外部服务、不把 manual 脚本计入稳定门禁，也不创建新的测试平台。

### SVG 高清及地图交互回归（2026-10-27）

补充旧 1×/新 2× 图片、DPR 1/2 清晰缩放上下限、极端宽高比完整路线优先、四边拖动/聚焦/回放不越界、触边去重/双语、resize 取景态与手动态保持、路段独立高亮/透明命中/原段位及返程/键盘/空白清除/拖动误触/筛选保持、多卡片和销毁。保持默认合成夹具，不调用真实图商；既有 Gantt 浏览器套件完整运行。真实 Gateway/图商联调单独显式执行，实际宿主无法验证时注明未验收。

#### 本轮执行结果

* Node 22.23.4 下两份 HTML 构建/确定性校验、189 项 Node、84 项串行 Playwright、17 项 Python 离线契约及 `./gradlew --offline quarkusBuild` 通过。包含旧/高清图片与 DPR 组合、极端画幅完整取景、边缘约束、独立路段高亮及保持回放运行状态，既有 Gantt 全量浏览器回归通过。本轮未运行 JVM 稳定测试，Java 与求解代码未改。
* 实际 Gateway Java 工作区服务、校验、安全投影、HTTP 图片下载及合成 SVG 生成单任务夹具，实际构建页面与官方 MCP 桥的跨仓验证通过；3 工程师、9 工单、12 路线，地图外部网络和地图子 iframe 均为 0。独立同页预览夹具人工检查了桌面路段选择、360px 宽度、全屏及 Map→Gantt，无脚本错误；图片与版本/管理员目录明确为合成数据，不冒充登录后的真实 Gateway 联调。
* Gateway 另用真实图商服务验证 2048×1536 和公开坐标位移对齐：AMAP 理论/实测逻辑位移 116.508/116，HERE 58.254/58，均成功合成单任务 SVG。HERE 当前 Java 直连失败，隔离测试经环境代理通过，未修改产品网络配置。授权图片只在内存处理，未以真实底图截图代替目标宿主验收。
* 最终 Map/Gantt HTML 使用新 hash，JAR 中两份 HTML 与工作区逐字节一致，不含 renderer 或静态 node_modules；版本保持 `1.1.3-alpha-SNAPSHOT`。未推送、导入、发布镜像或部署。真实运营任务、目标宿主内嵌图片 CSP、署名/缓存授权和部署环境 HERE 直连仍未验收；临时日志、合成截图与夹具仅在 Gateway 忽略预览目录。

#### 路线焦点黑框与全屏引导修正（2026-10-27）

原产物新增回归复现鼠标点击 SVG 路段时浏览器默认 `outline:auto`，以及缩放上限缺少全屏引导。修正后，明暗主题下鼠标/键盘路线均无矩形轮廓，沿线衬线与原配色、返程虚线保持；画布键盘焦点仍可见。中英文验证会话缩放/触边提示引导全屏，全屏及退出后的可见提示自动切换，相同模式/尺寸更新不重复播报，原手势去重保持。

两 HTML 构建/确定性校验、189 项 Node、88 项串行 Playwright（含完整 Gantt）、17 项 Python 契约及 `quarkusBuild` 通过；最终 JAR 与工作区 HTML 逐字节一致。消费实际 Gateway 工作区服务生成的合成高清单任务夹具，跨仓浏览器验证通过，地图外部网络及地图子 iframe 为 0。agent-browser 人工检查沿线高亮、两处中文提示及窄屏深色，临时浏览器已关闭；合成验证不是实际智能体宿主验收。本轮只修改 View、样式、文案和对应文档/测试，未运行 JVM 或真实图商测试，未升级版本、发布或部署。

#### 缩放与触边提示文案精简（2026-10-28）

中英文会话/全屏四种提示仅保留限制和操作引导，精确校验完整文案，不再附加范围或细节不会增加的解释。两 HTML 重建及确定性校验、189 项 Node、88 项串行 Playwright（含 Gantt 回归）通过；最终 HTML 中旧附加文案检查通过。未改变缩放、范围或交互逻辑，未运行 JVM、Python 契约、应用打包或真实图商测试；不代表实际宿主新增验收。未升级版本、发布或修改生产配置。

#### 1.1.4-alpha-SNAPSHOT 源码交付验证（2026-10-28）

升版后 Map/Gantt 构建/确定性校验、189 项 Node、88 项串行 Playwright（含完整 Gantt）、17 项 Python 展示契约及 4 项元数据目录契约通过。`allStableTest quarkusBuild` 串行完整复跑通过，138 项单元及 77 项应用测试均无失败/错误/跳过。初轮与 Gateway JVM 测试并发时，McpServerTest 因测试端口 8081 被占用无法启动；未改测试、断言或超时，串行复跑排除端口冲突后通过。1.1.4 JAR 中两份 HTML 与工作区逐字节一致，不含 renderer 或 static/node_modules。

Gradle、OpenAPI info.version、版本契约断言和镜像元数据同步。按用户确认提交源码并创建新本地 annotated tag，不推送、不发布镜像、不导入 Gateway 或部署；既有 tag/URI 不变。未重复进行真实图商或实际智能体宿主验收。

#### 1536 JPEG 与 1.5× 验收（2026-10-28）

两 HTML 构建/确定性校验、191 项 Node、99 项串行 Playwright（含完整 Gantt）、17 项 Python 展示契约及 `quarkusBuild` 通过。PNG/JPEG 在 1×/1.5×/2×、DPR 1/2 下解码、缩放边界通过；未知密度及横纵不一致明确失败。1.5× 继续覆盖路线/点位、取景、边缘、resize/全屏、回放、混合密度双卡片和销毁；无新增地图网络或子 iframe。

实际 Gateway 工作区校验、安全投影、HTTP 图片客户端及 Java 编码器的合成夹具完成 Java→最终 HTML 联调，3 工程师/9 工单/12 路线通过；上游 2048×1536 PNG 完整转为 1536×1152 JPEG。跨仓脚本在筛选后正好达到清晰上限时先缩小，再断言放大生效，不移除既定上限。Map hash 更新、Gantt 字节不变，本次 JVM JAR 内两 HTML 与工作区一致，不含 renderer/static node_modules。

Gateway 实际同任务完整 MCP 响应为 851,510 字节，低于当前宿主 1 MiB，余量 18.79%；这只证明该样本体积，不能替代真实 GPT 展示验收。真实任务图片/正文未保存到测试产物；版本、manifest、REST/OpenAPI 和求解代码不变，无图片档字段或版本分流，未运行本仓 JVM 稳定测试或 native 构建。上述本地验收阶段未提交、推送、正式导入/部署或改生产配置；随后用户授权的开发 SNAPSHOT 重打及发布边界见[部署说明](deployment.md#2026-10-28-开发-snapshot-重发授权)。已发布页面仍待配套更新，实际 GPT、HERE 真实服务与视觉观感未验收。

### 首次元数据补取与 1.1.6-alpha-SNAPSHOT 验证（2026-11-09）

Node 24.22.2 下两份 MCP HTML 构建/确定性校验及 209 项 Node 测试通过；17 项 Python 展示契约和 4 项元数据目录契约通过。共享桥用例覆盖可信工具/原入参/摘要身份门禁、握手时序、一次请求、重复通知不循环、正常完整首包零补取、业务/权限/非法元数据不重试，以及新输入、取消、销毁、工具绑定变化、旧任务/工程师摘要和晚到结果隔离。模拟 SDK 超时与拒绝只输出固定安全错误，不暴露上游详情。

实际构建 HTML 与官方 SDK 在原仓库配置、单 worker 下通过 113 项 Playwright（14 项新增补取、99 项既有回归），包括 Map/Gantt 成功恢复、直接回复仍缺字段后的安全降级、全部 Gantt 与地图布局/交互、严格 CSP、零外部请求及大集合。初次因本机缺少项目匹配浏览器而使用缓存 Chrome 156，出现 7 项既有悬浮提示/DPR2 断言失败；安装 Playwright 对应 Chrome/Headless Shell 151.0.7922.34（revision 1234）后，原配置全量通过，未调整产品实现或弱化相关断言。

`./gradlew --offline allStableTest quarkusBuild` 通过（142 项单元、81 项应用测试，失败/错误/跳过均为 0），版本契约验证运行时、发布 OpenAPI 与 Gateway 元数据一致。最终 HTML 重建后再次 `quarkusBuild`，JAR 内 Map/Gantt 与工作区逐字节一致，不含 renderer、旧单页或 `static/node_modules`。Markdown 本地链接、无新增标题跳级及 `git diff --check` 通过。此次按用户确认提交引擎改动并创建新本地 annotated tag `v1.1.6-alpha-SNAPSHOT`，未推送、发布镜像、导入 Gateway 或部署；未运行真实 Quick/其他宿主、生产 Gateway 或真实图商验收。

### 1.1.7-alpha-SNAPSHOT 兼容修复验证（2026-11-10）

最终两份 MCP HTML 构建/确定性校验、220 项 Node、119 项串行 Playwright、17 项 Python 展示契约和 4 项元数据目录契约通过；`allStableTest quarkusBuild` 通过（142 项单元、81 项应用测试）。最终 1.1.7 JAR 内两 HTML 与工作区逐字节一致，不含 `static/node_modules`；Gateway 四个相关专项套件另有 69 项通过。双层宿主回归使用真实构建 HTML，验证两卡片仅上报高度，在强制滚动条、缩放和重新挂载后保持容器宽度并实际显示图形，且无额外工具调用或外部请求。

真实 Quick 1.2.4308 使用已发布的 1.1.6 卡片及临时宿主 `min-width:100%` 后，右侧 Session tabs 的 HERE 地图路线及 Gantt 工程师排程均已显示；地图首次一次 `MAP_SNAPSHOT_UPSTREAM_ERROR` 经一次只读重试恢复。测试会话内新卡片另有资源读取失败，前序有 sandbox ready 超时，均未完成根因确认。该现场结果不计为新版完整验收，新版发布导入、会话内与侧边卡片、两卡片重新打开仍须验收。详细边界见[组件验证记录](../components/mcp-app.md#6-验证与交付)。此处为提交前验证记录，当时尚未发布 tag、镜像、部署或导入 Gateway。

### 2026-11-11 地图布局开发 SNAPSHOT 交付验证

本轮 3:2/单行工具栏与工程师筛选候选的两份 HTML 构建/确定性校验、220 项 Node、143 项串行 Playwright 和 17 项 Python 契约通过。随后在仅含本轮暂存树的独立目录执行 `allStableTest quarkusBuild`，142 项单元、81 项应用测试全部通过，失败、错误、跳过均为 0；最终 1.1.7 JAR 内 Map/Gantt HTML 与暂存产物逐字节一致，不含 renderer、旧单页或 `static/node_modules`。最终源码与前述前端验证候选一致，最后仅补充交付文档。按[本轮交付范围](deployment.md#2026-11-11-会话地图布局开发-snapshot-重打)提交并重打本地 tag，未推送、发布镜像、导入、部署或进行真实 GPT/Quick 验收。

### 2026-11-11 工单圆点固定屏幕尺寸验证

两份 MCP HTML 重建及确定性校验、220 项 Node、151 项串行 Playwright 和 17 项 Python 契约通过。新增 8 项浏览器测试以实际屏幕几何验证 320/672/920px、DPR 1/2 下普通/选中尺寸、字号与白边、投影中心、序号居中及完整长序号、配色、缩放/平移/取景、重复取景无漂移、筛选/全屏/resize、透明点击区与键盘/详情联动、双卡片及销毁隔离；包含原 Gantt、超大集合及双层宿主尺寸回归。另使用 Gateway Java 生成的合成信封完成跨仓浏览器验证，3 工程师/9 工单/12 路线通过，9 个普通圆点外径实测约 22px，外部地图请求及子 iframe 为 0。Java、服务端 SVG、协议与版本未改，未运行 JVM 或应用打包，未提交、推送、重打 tag、导入、部署或进行真实宿主验收。

### 2026-11-11 工程师人形与同起点汇总验证

两份 MCP HTML 重建与确定性校验、220 项 Node、163 项串行 Playwright（含工单、完整 Gantt 及双层宿主尺寸）和 17 项 Python 契约通过。新增 12 项工程师浏览器测试覆盖固定尺寸和坐标、按需姓名及焦点、精确同起点汇总和相邻点分离、有界 200 人列表、长姓名/同名日期/恶意文本/特殊 ID、键盘及点击选择、隐藏起点不参与命中、回放移动/恢复及播放状态、集合/模式/resize/手势/失焦/隐藏/结果/权限变化与双卡片销毁。另通过 Gateway Java 合成信封的 3 工程师/9 工单/12 路线跨仓浏览器验证，无外部地图请求或子 iframe，桌面及 320px 实际构建截图已检查。未修改 Java、服务端 SVG、协议、版本或 tag，未运行 JVM 测试或应用打包，未提交、推送、导入、部署或执行真实宿主验收。
