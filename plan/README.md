# 智能计划算法草稿

本目录独立于 Android 和 Python 服务。PlanService 描述可能的客户端接口，service/Planner 是本地排程算法，两者尚未连接。这里没有网络客户端、数据库实现或应用启动入口。

## 排程过程

1. 通过 ProgressProvider 获取当前周期的有效成绩日期，按日期去重，再按年级计算剩余目标。
2. 每个空闲日选取与 SchoolHours 配置相交的最长窗口。窗口代表可用时间，尚未校验服务端的 50 分钟时长要求。
3. 扣除本周已完成次数，按每天最多一次、每周最多三次分配候选日。此规则来自模块需求，与现有服务端的按周补足逻辑有差异。
4. 缺跑调整保留已完成任务，预览列出新增和移除项。确认时重新读取成绩、原计划和可用时段，检查通过后才调用存储接口。

## 手动验证

在仓库根目录用 PowerShell 和 JDK 17 执行以下命令。测试数据只在内存中使用，编译文件放在临时目录。

```powershell
$out = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$files = (Get-ChildItem plan -Recurse -Filter *.java).FullName
javac --release 8 -encoding UTF-8 -d $out $files
java "-Dfile.encoding=UTF-8" -cp $out cn.edu.campusrunning.plan.PlanTest
```
