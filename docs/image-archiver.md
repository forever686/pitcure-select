# Picture Select UI Notes

## 主流程
1. 用户拖拽图片到页面
2. 页面把图片转为 Data URL，发给本地服务
3. 本地服务调用 AI，并结合规则做建议分类
4. 页面展示每张图的 AI 原因、命中规则、目标目录
5. 用户确认或手动修改后执行归档

## 本地存储
- `data/image-archiver/store`: 配置与规则
- `data/image-archiver/jobs`: 每次分析任务
- `data/image-archiver/logs`: jsonl 执行日志
- `data/image-archiver/temp`: 临时图片副本
- `data/image-archiver/archive`: 最终归档目录
