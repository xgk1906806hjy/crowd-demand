# 需求社 · crowd-demand

> 把真实需求说清楚，让愿意做的人看见并应征。平台只做发布与展示，不碰钱、不参与交易。

一个需求发布与展示平台。实名用户把需求写清楚，可以顺手写上预算或报酬（备注）；愿意实现的人提交应征方案，需求方选定后双方自行联系与结算。平台不托管资金、不代收代付、不做担保。

---

## 为什么做这个

"发需求"这类平台并不缺，缺的是**把需求说清楚、并且真的有人接**。

| 现有形态 | 缺陷 |
|---|---|
| Canny / UserVoice 等产品反馈板 | 每个板子只属于一家公司，不是公共需求市场 |
| Reddit / Product Hunt | 只能决定"什么火"，没人有义务实现 |
| 众筹 / 外包 / 悬赏平台 | 一旦涉及资金，平台就被迫承担兑付、退款、纠纷与牌照责任 |

本项目的判断是：**需求本身就有价值，不需要用钱来"验证"；平台也不该碰钱。**

## 核心机制

```
发布需求（描述 + 备注 + 免责承诺）
   → 征集中（接受应征）
   → 开发者提交应征（思路 + 可选预估费用 / 工期 / 联系方式）
   → 需求方选定一份 → 对接中（双方自行联系与结算）
   → 已完成 / 已关闭（关闭后可重新打开）
```

三个关键设计：

1. **不分类。** 没有"无偿 / 众筹 / 悬赏"，只有"需求"。有偿还是无偿，写在备注里即可。
2. **平台不碰钱。** 不托管、不代收代付、不放款、不退款；发布时必须勾选并留痕免责承诺。
3. **选定只是开始。** 选定应征只代表"愿意进一步沟通"，不产生任何资金动作，也不构成平台担保。

需求状态由发起者自己推进；连续 30 天没有任何状态变化的需求会被系统自动关闭，关闭后发起者可自行重新打开，每次操作都会把 30 天展示有效期重新起算（F35）。

## 功能清单

### 核心（已实现）

| 模块 | 编号 | 功能 |
|---|---|---|
| 账号 | F01 | 手机号/邮箱验证码注册登录（注册即登录） |
| 账号 | F32 | 用户名密码注册（免验证码，注册即登录，IP 限流） |
| 账号 | F31 | 账号密码登录 + 邮箱绑定（scrypt、失败锁定、防枚举） |
| | F02 | 实名认证（身份证校验 + 一人一号 + HMAC 脱敏存储） |
| | F03 | 角色申请与信誉分（需求方 / 开发者 / 运营） |
| 需求 | F04 | 需求发布（草稿 / 发布 / 备注 / 承诺校验） |
| | F05 | 需求列表、详情、搜索、排序、筛选 |
| | F06 | 需求状态机（5 状态集中流转 + 状态日志，发起者自主推进） |
| | F08 | 榜单（应征最多 / 最新发布 / 即将截止） |
| | F35 | 展示有效期（30 天无变化自动关闭 + 关闭后可重新打开 + 每次操作刷新计时） |
| 应征 | F12 | 应征提交（不限角色，费用与工期可留空） |
| | F13 | 选定应征（需求进入对接中，不建项目、不涉资金） |
| 体验 | F33 | 用户控制台页内面板（模块单页切换，不整页跳转） |
| 运营 | F18 | 管理后台（需求强制流转） |
| | F20 | 举报与处理 |
| 采集 | F29 | 定时挖需求（9 个公开渠道 + 提及聚合 + 需求热榜 + 后台审核） |
| **单形态** | **F34** | **去掉三模式与资金链路，统一为需求 + 备注 + 承诺 + 应征** |

### 增强（已实现）

| 编号 | 功能 |
|---|---|
| F21 | 需求模板与发布引导（4 类模板 + 自查清单，只预填不覆盖标题） |
| F24 | 开发者资料、作品集与运营认证（应征卡片展示认证徽标） |
| F27 | 运营数据看板（发布 → 应征 → 对接 → 完成 漏斗） |

### 已下线（v0.9，编号保留不再实现）

F07 投票、F09 付费承诺、F10 资金托管与账本、F11 达标判定、F14 里程碑拆分、F15 里程碑验收、F16 里程碑放款、F17 最终结算、F19 资金流水、F22 反刷票、F23 承诺档位与退出、F25 交付物托管、F26 交付后评价、F28 有偿悬赏、F30 无偿认领。

## 技术栈

| 层次 | 选型 | 选择理由 |
|---|---|---|
| 全栈框架 | Next.js 15 (App Router) + React 19 | 服务端渲染利于需求广场 SEO，Route Handler 省掉独立后端 |
| 语言 | TypeScript 5.7 (strict) | 状态机与并发控制需要强类型兜底 |
| 数据库 | PostgreSQL 16 | 事务、唯一约束、乐观并发控制 |
| ORM | Prisma 6 | Schema 即文档，迁移可追溯 |
| 认证 | jose JWT + HttpOnly Cookie | 比 Auth.js 更轻，接口层统一 `getSession()`，可替换 |
| 校验 | Zod | 边界输入校验 |
| 样式 | Tailwind CSS 3.4 | 快速迭代 |
| 测试 | Vitest | 领域层用内存 mock，无需真实数据库即可验证业务规则 |
| 部署 | Docker + Docker Compose | 单机可复现部署 |

### 三条不可妥协的技术规则

1. **状态流转集中在状态机**（`src/domain/need/state-machine.ts`），业务代码不得直接改 `status` 字段。
2. **选定应征用乐观并发控制**，`updateMany({ where: { id, status } })` 的 `count !== 1` 必须回滚。
3. **短信 / 邮件 / 实名走适配器**，生产环境缺少真实实现时直接抛错拦截（`APP_ENV=demo` 才放行并告警）。

## 快速开始

### 前置要求

- Node.js ≥ 20
- PostgreSQL 16（或 Docker）

### 本地开发

```bash
# 1. 安装依赖
npm install

# 2. 准备环境变量
cp .env.example .env
# 编辑 .env，至少确认 DATABASE_URL 与 AUTH_SECRET

# 3. 启动依赖服务（PostgreSQL / Redis）
docker compose up -d

# 4. 初始化数据库
npx prisma generate
npm run db:push

# 5. 写入演示数据（可选）
npm run db:seed

# 6. 启动开发服务器
npm run dev
```

访问 http://localhost:3000

> **网络受限环境**：若 `npm install` 卡在 Prisma 引擎下载，改用
> `npm install --registry=https://registry.npmmirror.com`，
> 生成客户端时加 `PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma`。

### 演示账号

`npm run db:seed` 会写入一个运营账号与一条示例需求。开发环境下短信为 Mock，**验证码会直接打印在服务端日志里**。

## 目录结构

```
crowd-demand/
├── AGENTS.md                    # 开发规则（AI/人协作必读）
├── prisma/
│   ├── schema.prisma            # 数据模型（16 张表）
│   ├── init.sql                 # 空库初始化脚本
│   ├── patches/                 # 增量补丁（幂等，部署时按文件名顺序应用）
│   └── seed.ts                  # 演示数据
├── src/
│   ├── app/
│   │   ├── (public)/            # 公开页：需求广场、详情、热榜、登录
│   │   ├── (console)/           # 登录后：控制台、我的需求、发布需求、实名
│   │   ├── admin/               # 运营后台
│   │   └── api/                 # 19 个 Route Handler
│   ├── domain/                  # 领域层（业务规则的唯一来源）
│   │   ├── auth/ kyc/ role/ reputation/
│   │   ├── need/ proposal/ builder/
│   │   ├── admin/ clue/
│   │   └── report/ shared/
│   ├── infrastructure/          # 适配器：prisma / sms / email / kyc / clue
│   ├── components/              # UI 组件
│   └── lib/                     # session / env / api-response / uploads / display
├── tests/                       # 单元测试（内存 mock，不依赖数据库）
├── docs/                        # 需求、方案、每个功能的档案
│   ├── PRD.md
│   ├── 开发方案.md
│   ├── 技术栈.md
│   ├── 部署流程.md
│   └── F01-用户注册登录/ ...     # 每个功能一目录，含说明 + 改动记录
└── deploy/                      # 生产部署（compose / nginx / 脚本）
```

## 数据模型概览

16 张表，围绕四条链路组织：

- **身份**：`User` `KycRecord` `VerificationCode`
- **需求与应征**：`Need` `NeedStatusLog` `Proposal`
- **开发者**：`BuilderProfile` `PortfolioItem`
- **治理与采集**：`AuditLog` `Report` `DemandSource` `DemandClue` `ClueMention` `ClueCandidate` `ClueQuery` `CronState`

关键约束：
- `User.kycIdNumberHash` 唯一 → 一人一号
- `Proposal @@unique([needId, builderId])` → 一个实现方对一个需求只有一份应征
- `Need.status` 只能经 `transitionNeedInTx` 变更，并与 `NeedStatusLog` 同事务提交

> 原 `Pledge` / `LedgerEntry` / `PaymentOrder` / `BountyEscrow` / `Vote` / `ProposalVote` / `Project` / `Milestone` / `Payout` / `Review` 已随资金链路删除。

## 测试

```bash
npm run typecheck   # 类型检查
npm test            # 单元测试（229 个用例）
npm run build       # 生产构建
```

测试策略：领域服务通过依赖注入接收 `db`，测试用内存 mock 实现，覆盖状态机流转、历史状态只读、承诺必勾、应征去重、选定并发、看板漏斗等业务规则，不需要启动数据库。

## 部署

生产部署见 **[docs/部署流程.md](docs/部署流程.md)**，包含 Docker 单机部署、手动部署、数据库结构初始化、备份与常见故障处理。

当前演示实例：**http://192.168.100.106:8000**（内网 Ubuntu 虚拟机，部署目录 `/home/arzopa/apps/crowd-demand`；`APP_ENV=demo`，短信/实名均为 Mock，仅用于功能验收）。

部署后务必执行端到端冒烟（真实 HTTP，覆盖注册 → 实名 → 发布（备注 + 承诺）→ 应征 → 选定 → 完成，并断言旧资金接口全部 404）：

```bash
./deploy/smoke.sh                              # 默认 http://127.0.0.1:8000
./deploy/smoke.sh http://192.168.100.106:8000
```

认证专项冒烟（邮箱验证码注册、密码设置/登录、邮箱绑定、防爆破锁定、用户名注册）：

```bash
./deploy/smoke-auth.sh                         # 约 2 分钟（含 61s 限流等待）
```

需求采集专项冒烟：

```bash
./deploy/smoke-f29.sh
```

结构与页面验证（新列、旧表删除、旧接口 404、看板口径）：

```bash
./deploy/check-p1.sh
```

## 合规声明

本项目不涉及资金归集，但仍涉及实名信息，落地前必须确认：

- 平台**不设资金池、不代收代付、不托管、不放款、不退款**，不以任何形式承诺兑付。
- 发布需求必须实名，并勾选免责承诺（勾选时间与文案版本落库留痕）。
- 身份证号仅存储 **HMAC-SHA256 哈希**，明文不落库、不出现在任何 API 响应。
- 所有敏感操作写审计日志，日志不可物理删除。
- 面向用户的文案禁止出现"投资、收益、回报、股权、保本、返利"。

## 当前状态

- v0.9 单形态改造已完成（2026-12-08）：三模式与全部资金链路下线，需求统一为「描述 + 备注 + 承诺」，开发者统一以「应征」响应；表数 26 → 16，接口 45 → 19，单测 316 → 229（全部通过），`next build` 通过。
- 状态机收敛为 5 态：草稿 → 征集中 → 对接中 → 已完成 / 已关闭；已关闭可由发起者重新打开回到「征集中」；历史状态（PLEDGING / BIDDING / ACCEPTING / FAILED / REFUNDED）只读，展示层统一映射为当前语义。
- v1.0 展示有效期（F35，2026-12-09）：`Need.lastActivityAt` 记录最后一次生命周期变化；连续 30 天无变化的「征集中 / 对接中」需求由系统自动关闭（cron `needs-expire` + 读写路径 5 分钟节流兜底扫描）；关闭后发起者可重新打开；每次状态流转都把有效期重新起算为 30 天。单测 262 例全部通过。
- 应征支持「只填文字」：预估费用、工期、联系方式均可留空（面议 / 待沟通）。
- 附件可上传（`/api/uploads` → `/api/files/[name]`，≤5MB，png/jpeg/webp/pdf），MVP 落本地 `UPLOAD_DIR`。
- 短信、实名两个外部能力仍为 Mock 适配器。合规校验统一收敛到 `assertMockAdapterAllowed()`：`NODE_ENV=production` 下默认抛错拦截，只有显式声明 `APP_ENV=demo` 的内部演示实例才放行，并在日志持续告警。
- 验证码通道支持真实发送（零新增依赖）：邮件 `EMAIL_ADAPTER=smtp`（QQ/163 授权码即可），短信 `SMS_ADAPTER=aliyun|tencent`（需审核通过的签名模板）。默认仍 Mock，配置方法见 `docs/部署流程.md`。
- 认证支持四种方式：手机号验证码、邮箱验证码、用户名密码注册、账号密码登录（用户名/手机号/邮箱，scrypt 哈希、失败 5 次锁 15 分钟、防枚举）。
- 定时挖需求已上线（F29）：cron 定时采集公开检索结果，9 个来源全开——国内 CSDN / 微信公众号 / 掘金 / 抖音 / 快手，海外 Hacker News / V2EX / Reddit 许愿板，外加可选联网搜索；同一痛点自动聚合，`(来源, 外部ID)` 幂等去重、作者哈希去重计「提及人数」；可选接入 OpenAI 兼容大模型做真伪需求判定与标题归一，未配置自动降级规则聚合。
- 已知限制：F29 的「线索一键转正式需求」待补；Playwright E2E 尚未实现；微博/小红书/知乎/贴吧需登录或请求签名，未做绕过故未接入；V2EX/Reddit 依赖境外网络；看板暂无时间筛选与导出。
- 增量 schema 变更需执行 `prisma/patches/*.sql`（`deploy.sh` 已内置自动应用与 `_SchemaPatch` 记账）。

## 开发规范

新增功能前请先读 [AGENTS.md](AGENTS.md)。核心约定：**每开发一个功能，必须在 `docs/` 下新建 `Fxx-功能名/` 目录，内含 `功能详细说明.md` 与 `改动记录.md`**，从 `docs/_TEMPLATE/` 复制模板。
