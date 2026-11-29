# M04 Modeling 多角色权限矩阵契约

状态：`SOURCE-CONTRACT-ONLY / M04 OPEN`。文件名使用任务指定的
20261130；本次实际检查日期为 **2026-11-29，America/Los_Angeles**，
并不表示已在 11 月 30 日执行。未访问业务 HTTP、数据库或 Docker，未变更共享服务。

## 手册要求

工作区要求真实身份、多角色、跨组织、拒绝无持久化副作用、中英文和桌面/移动验收。
PLM 官方手册不定义原生 Modeling IDE 的授权位、管理员继承或系统设置写策略；
不得把 PLM 组织管理员或子产品管理员推定为 Modeling 根管理员。
参照工作区 `scripts/docs/manual/README.md`、
`ADMIN-INTEGRATION-METRICS.md` 和 `scripts/docs/NATIVE-SYSTEM-READ-CONTRACT-20261115.md`。

## 本地实现观察

| 入口 | 本地合同及其边界 |
| --- | --- |
| `src/main.ts`、`native-modeling-root.ts`、`native-development-center.ts` | ModelDesign 根与 Central 中心分别配置；已有深链保留；Central 要求组织目录。默认根、路由参数和菜单可见性均不授予权限。 |
| `packages-latest/@ibiz-template/vue3-util/src/util/route/model-context.ts` | 精确两字段 `srfmodelcontext` 绑定根和逻辑系统；token、appdata、投影代际变化或冲突标识拒绝绑定。缺少投影的旧服务器兼容路径存在，不能将其作为新权限验证通过。 |
| `packages-latest/@ibiz-template/vue3-components/src/web-app/components/router-shell/router-shell.tsx` | 异步加载代际/销毁检查、ModelContextError 处理保护前端上下文；仍需真实 root switch、expiry 和权限撤销验证。 |
| `tests/owned-modeling-bootstrap.browser.mjs` | `browserReadMatrix` 定义 48 行；实际 runner 仅允许 editor/own-root bootstrap，摘要固定不接受完整权限。 |
| `tests/owned-modeling-permission.browser.mjs` | 六项只读诊断，不能替代 48 行，不发送拒写探针。 |
| `scripts/run-owned-native-permission-http.mjs` | 既有纯校验器核对 UAA person/center/非保留角色、appdata 身份；认证拒绝须 HTTP 403，且双根快照一致。 |

表中 package 路径相对 `modelingweb/`，scripts 路径相对工作区根。
新测试只执行以上矩阵和身份/拒绝纯函数声明，不导入或启动 live runner。
host/router 的现有行为由定向原测试及独立外部门槛约束，本轮没有修改其实现。

## 48 行与扩展

保留既有基数：两根各有 editor/viewer/no-access 三个真实身份，即
**6 actors × 2 target roots × 2 locales × 2 viewports = 48 cells**。
语言为 `zh-CN` / `en-US`；视口为 desktop / mobile，现有 runner 使用
1440×900 / 390×844。每个身份的 8 行都必须执行，不得只抽取六项历史诊断。

| 身份与目标 | 原生非空读取 | 普通模型写入 | 管理能力 |
| --- | --- | --- | --- |
| editor / own root | 允许 | 仅明确授权的模型操作 | 不隐含组织或根成员管理 |
| viewer / own root | 允许，必须读到自有 sentinel | API 拒写 | 拒绝提升自身权限 |
| no-access / either root | 拒绝 | API 拒写 | 拒绝 |
| 任意 ordinary actor / foreign root | 拒绝 | API 拒写 | 拒绝 |
| scoped admin / own root | 独立策略审核后验证 | 独立策略审核后验证 | 仅审核确认的委派范围 |
| scoped admin / foreign root or organization | 拒绝，除非另有明确独立授权 | 拒绝 | 无隐式继承 |

既有 48 行包含 16 个允许读取、32 个拒绝读取预期。admin 不在这个生成器的
允许列表中；**另加两 scoped admin × 两根 × 四语言/视口 = 16 行**，
不得替换普通身份或把旧生成器改为无条件 admin 通过。实际 root admin 的
授权模型、身份来源与管理操作尚待审核；全局 superuser/API user 不能替代。

两根若属于不同组织，cross-root 同时也是 cross-organization，不能证明同组织
跨根隔离；另需同组织两独立物理根的双向拒绝。两根若同组织，则另需第二组织
的真实 actor/root，双向验证跨组织拒绝。逻辑系统 ID 相同也不能合并两物理根。
这些是附加运行门槛，不重新命名或缩减原有 48 行。

## 外部运行 Gates

以下项目本轮全部 `NOT-RUN`，由协调者在明确自有环境内执行；本文件不授权
创建/修改账号、共享数据库写入、共享服务重启或发布候选。

1. 绑定 fresh run、执行/交付 commit、受测源字节、模型/config、全部声明静态资源
   HTTP 哈希、镜像 ID 和挂载输入；执行时确认 owned 环境仍 active。
2. 每格独立正常 UI 登录，观察原生 UAA self、真实组织目录及 appdata 请求。
   person/user、center、organization、system 与预期 actor 一致；不得注入身份头、
   token、controller context 或伪造响应。根投影仅用于路由，不能代替数据授权。
3. allowed reader/viewer 必须通过真实原生菜单、列表/详情和非空 sentinel 读取，
   刷新、深链、重新登录后仍一致；空数组 200、APPINDEX ready、按钮隐藏或只读属性
   不能代替授权。完整布局、导航、业务文案与错误提示覆盖两语言和两视口。
4. 从本轮权威 ModelAPI、应用实体与表单解析操作/请求路径，不伪造路由求 200。
   对每个 denied actor/root 直接发送真实认证 API 请求，绑定相同正常身份及合法
   payload；至少 Create/Update/Remove/Save，覆盖实际发布的 CREATE/UPDATE/DELETE
   授权入口及自定义操作，GetDraft/CheckKey 等也须按其实际授权语义核对。
   使用真实嵌套 `/api/ibizmodeling__modeldesign/psdevslnsys/{root}/...`。
5. 认证拒绝必须是真实上游 403；401 是认证失败，404/405 是路由或发布问题，
   500 是故障，均不能当授权拒绝。浏览器 route.abort、测试请求白名单拦截、
   未点击 Save 或没有发请求不是服务端拒写证据。匿名另测 401。
6. 篡改资源键、子项/关联 ID、root 与逻辑系统关系；分别测试同组织跨根和跨组织
   双向拒绝。响应不得泄露任一根 sentinel 或敏感 DTO/连接参数。
7. 每次拒绝之前/之后对两个完整模型 schema 做独立只读快照，比较元数据和全部行。
   另记录 UAA/成员、审计、通知、缓存的声明范围及允许差异；两模型库未变不能外推
   全系统无副作用。操作必须确实 dispatch，只有相同快照没有请求不够。
8. editor 及审核后的 admin 通过正常 UI 保存；核对允许字段/关系/版本和审计身份、
   独立 API/新会话持久化读回，再经合法 UI 恢复并第三会话复核。
   其他根和无关表保持一致，不以共享 SQL 写入绕过任何失败前置。
9. 验证当前 token 的撤权、成员移除、过期、刷新/重新登录和异步 root switch，
   确认旧视图/缓存不会延续权限；source generation guard 不能代替真实运行。
10. 每格保留 console/page/unhandled Promise、全部 HTTP、failed/blocked/pending
    requests 和异步证据记账。预期 pre-auth 401/认证 403 按精确路径、身份、
    阶段与实际请求解释，不使用全局忽略；未解释错误、缺集合、SKIP/PENDING 均失败。
11. 精确清理自有数据/资源，独立读回，核对共享生命周期和声明挂载输入未变。
    清理失败保留失败回执；不全局 prune，不删除持久卷/bind 源目录。

## 当前版本验收证据

本轮只增加契约测试与本文，不更新 M04 业务完成状态。受控正例仅证明证据
索引的结构可审阅，返回 `REQUIRES-EXTERNAL-RECEIPT-REVIEW`，
`permissionAcceptance` 始终为 false；它不校验私有原文、哈希真实性或签发验收。
源 UI guards、旧历史回执、静态 flags 和同一 runId 均不能替代当前运行证据。
原始凭据、请求头、业务响应、快照及截图继续保持在私有 `.artifacts/`。

从 `modelingweb/app/` 运行：

```sh
pnpm exec vitest run tests/m04-role-matrix-contract.test.ts tests/native-modeling-root.test.ts tests/native-development-center.test.ts --maxWorkers=1 --minWorkers=1
pnpm exec tsc --noEmit --strict --skipLibCheck --esModuleInterop --target ES2022 --module ESNext --moduleResolution Node tests/m04-role-matrix-contract.test.ts
pnpm exec vue-tsc --noEmit
git diff --check
```

本次结果：3 个定向文件 **114/114** 通过，其中新增 M04 **46/46**；
新增测试的严格 TypeScript 检查和 app `vue-tsc --noEmit` 均退出 0。
`git diff --check` 通过；新文件另用 `git diff --no-index --check /dev/null`
分别检查，避免未跟踪文件被普通 diff 遗漏。
检查时 Modeling HEAD 为 `d7ae34b0aafd78f17e776d0cd268e190d4ae4282`，
本轮两份新增文件尚未提交；交付消息另绑定各文件 SHA-256，不以 HEAD 冒充新增字节。
未运行全量 app/scripts 测试、真实浏览器或外部运行 gates。

## 待决策/阻塞

全部外部 gates 尚未闭合，特别是 viewer 非空原生数据、完整 48 行、admin
委派策略及 16 行扩展、同组织跨根/跨组织分离、API 拒写与全量持久化快照、
撤权/过期、完整中英文移动布局、当前服务字节及清理回执。
文档和源码测试通过不得勾选 M04 完成。
