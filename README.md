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

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # 生产构建验证
npm start
```

发音使用浏览器 Web Speech API（en-US 慢速）；无英文语音包时界面会提示家长朗读。

## 数据与多设备同步

- 本地为主：进度存浏览器 IndexedDB（固定库名、稳定 ID、`schemaVersion`）。
- 向前兼容：迁移只增字段/存储，不删旧数据；未知字段原样保留；
  新增单元/单词/游戏不影响旧进度。
- 云同步（可选）：家庭同步码 + `GET/PUT /api/sync`。
  同步码只以 sha256 哈希作为数据库主键，原始码不入库。
  合并规则：已学取并集、星星/次数取最大值、记录带 `updatedAt`。
- 未配置 `DATABASE_URL` 时 API 返回 501，应用自动降级为纯本地模式。

## 部署 Vercel + Neon（免费档）

1. 在 Neon（或 Supabase）新建免费 Postgres，复制连接串。
2. 在数据库 SQL 编辑器执行 `db.sql` 建表 `sync_profiles`。
3. 把本仓库推到 GitHub，在 Vercel 导入项目（框架自动识别 Next.js）。
4. 在 Vercel 项目 Settings → Environment Variables 添加
   `DATABASE_URL=<Neon 连接串>`（参考 `.env.example`，不要把真实密钥提交进代码）。
5. Deploy。之后每次 push 自动部署，域名不变；数据结构向前兼容，旧设备进度不丢。

## 结构

```
app/page.tsx          首页路径 / 每课流程 / Phonics / 家长角
app/api/sync/route.ts 云同步 API（GET/PUT）
lib/curriculum.ts     课程数据（单元、chant、故事、TPR、Phonics）
lib/storage.ts        IndexedDB、掌握度、间隔复习、合并与同步客户端
lib/speech.ts         Web Speech 发音与降级
db.sql                sync_profiles 建表 SQL
```
