# Amazon Product Image Test Categories

当前测试分类按亚马逊上架图片常见类型拆分：

- `main-image`: 主图 / 白底图
- `lifestyle`: 场景图 / 模特图
- `infographic`: 卖点图 / 信息图
- `detail-closeup`: 细节特写
- `size-chart`: 尺寸图 / 规格图
- `packaging`: 包装图
- `variation-swatch`: 颜色或款式变体图
- `certificate-or-doc`: 证书 / 说明书 / 报告

## 测试方法
1. 把两张随机图片放进 `data/image-archiver/intake`
2. 执行 `npm run archive-images`
3. 查看图片是否进入对应分类目录
4. 如果不能稳定命中，图片会进入 `review`

## 下一步
后续可以把 `classifier.mode` 从 `rules` 切到 `command`，接一个 AI 看图分类器，让 agent 对图片内容做判断，而不只是靠文件名关键词。
