# 英语启蒙乐园（Next.js）

四岁零基础英语启蒙：听说优先、理解先于开口、不做考试式读写。每天 10–15 分钟，一次一小课。

## 课程设计

参考 CEFR Pre-A1 / Cambridge Young Learners Starters 主题、Jolly Phonics 声音顺序、
Khan Academy Kids 早期读写 progression、TPR 全身反应法。所有 chant、故事、对话均为原创，
未抄袭任何教材原文、歌曲或图片。

- **Level 0 路径（9 单元）**：打招呼与情绪、颜色、数字 1–10、身体动作 TPR、家人、动物、
  食物、玩具衣物、日常指令。每单元 6–10 个核心词 + 1 个句型框架 + 1 首原创 chant +
  1 个小故事 + TPR 指令 + 家长线下练习提示。
- **每课固定流程**：热身 chant/故事 → 听词点图 → 跟读（MediaRecorder 录音回放，不上传）→
  TPR 动作指令 → 听音选图游戏 → 句型小对话 → 间隔复习（1/3/7 天）→ 得星与家长总结。
- **Phonics 独立线**：先语音意识（押韵、首音、音节拍手），再按
  s a t i p n → c k e h r m d → g o u l f b 教字母音（不是字母名），配动作和例词，
  简单拼读 sat/pin/tap 等；不要求书写，描红可选。
- **掌握度模型**：每个词/音素有 new → learning → familiar → mastered 状态，
  由听辨正确率、跟读次数、复习间隔共同更新，不只记“听过”。
- **家长角**：今日目标、已掌握/学习中列表、每周报告、线下陪练话术（中英对照）、屏幕时间提醒。

## 本地运行

需要先有 Supabase 数据库（见下），本地用 `.env.local` 配置连接串：

```bash
npm install
cp .env.example .env.local   # 填入 Supabase pooled 连接串 DATABASE_URL
npm run dev                  # http://localhost:3000
npm run build                # 生产构建验证
npm start
```

发音使用浏览器 Web Speech API（en-US 慢速）；无英文语音包时界面会提示家长朗读。
未配置 `DATABASE_URL` 时页面会明确提示「云端数据库未配置」，不会假装保存成功。

## 数据与多设备同步

- 进度直接存云端数据库（Supabase Postgres 免费档），不用本地 IndexedDB。
  浏览器只在 localStorage 记住家庭同步码本身，不存进度。
- 首次打开自动生成家庭同步码并提示家长保存；另一台设备在家长角输入
  同一个码，就继续同一份进度，不用注册账号。
- 同步码只以 sha256 哈希作为数据库主键，原始码不入库；
  表开启 RLS 且不给 anon/authenticated 任何权限，只能经服务端 API 访问。
- 数据向前兼容：稳定 ID、`schemaVersion`、迁移只增不删、未知字段原样保留；
  新增单元/单词/游戏不影响旧进度，分享/部署链接不变。
- 保存防抖（约 0.8 秒）；离线或保存失败时界面明确提示未保存并可重试。
- 合并规则（服务端执行）：已学取并集、星星/次数取最大值、记录带 `updatedAt`，
  两台设备同时玩不会互相覆盖。

## 部署 Vercel + Supabase（免费档）

1. 把本仓库推到 GitHub，在 Vercel 导入项目（框架自动识别 Next.js）。
2. 在 Vercel 项目里打开 Storage / Marketplace，添加 **Supabase**（免费档），
   按引导创建并关联到本项目；它会注入 Supabase 相关环境变量。
3. 确认环境变量里有 `DATABASE_URL`，值为 Supabase 的 **pooled 连接串**
   （Supavisor，端口 6543；Supabase Dashboard → Project Settings → Database
   → Connection string → URI，勾选 Use connection pooling）。
   若 Marketplace 只注入了 `POSTGRES_URL` 等变量，把 pooled 连接串复制为
   `DATABASE_URL` 添加到 Settings → Environment Variables。
   不要把真实密钥提交进代码。
4. 在 Supabase Dashboard → SQL Editor 执行本仓库 `db.sql` 建表 `sync_profiles`
   （含 RLS 锁定）。只执行一次，重复执行安全。
5. Deploy。之后每次 push 自动部署，域名不变；旧设备输入同一同步码即可继续。

本地开发同理：Supabase 建好后执行 `db.sql`，把 pooled 连接串写进 `.env.local`
的 `DATABASE_URL`（参考 `.env.example`）。

## 结构

```
app/page.tsx          首页路径 / 每课流程 / Phonics / 家长角
app/api/sync/route.ts 云同步 API（GET/PUT，服务端访问 Supabase）
lib/curriculum.ts     课程数据（单元、chant、故事、TPR、Phonics）
lib/storage.ts        掌握度、间隔复习、合并与云同步客户端（同步码存 localStorage）
lib/speech.ts         Web Speech 发音与降级
db.sql                Supabase 建表 SQL（sync_profiles + RLS）
```
