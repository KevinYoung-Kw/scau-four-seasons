# 把五山的水波、日照和地形用进自己的游戏

复制 `wushan.mjs` 和 [LICENSE-MIT](LICENSE-MIT) 到你的项目即可。运行时没有第三方依赖，不加载校园模型，也不需要 Blender。

在这个目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，浏览器打开 [湖心](http://127.0.0.1:8000/demo.html)。拖动时间改变湖面的光，按暂停查看静止时的分辨率。示例中的水鸟是用着色器画出的简笔剪影。

## 让角色贴地，随时间改变光线

```js
import {createHeightField, solarPosition, shadowCascade} from './wushan.mjs';

const height = createHeightField({
  west: 0, north: 10, spacing: 2, columns: 2, rows: 2,
  samples: [0, 1, 3, 4],
});
const player = [1, 9, height(1, 9)]; // 格子中心，海拔 2 米
const sun = solarPosition(1, 17 * 60); // 夏日 17:00，指向太阳
const shadow = shadowCascade(player, sun, 31, 2048);
```

- 坐标轴依次为东、北、上，长度用米。高度按从北到南逐行存放，每行从西到东。厘米数据加 `scale: 0.01`。双线性采样在边缘保留原版的十万分之一格内缩，越界时取边界附近的值。
- `solarPosition(季节, 当地分钟数, 选项)` 支持小数分钟。春夏秋冬依次为 0 到 3，默认广州，第三参数可传 `{latitude: 23.16, longitude: 113.353, utcOffset: 8, day: 177}`。指定年内日序 1 到 365 时覆盖季节日期。日落后可用 `sun[2] <= 0` 关闭直射光。
- `shadowCascade(中心, 光向量, 半径, 阴影贴图边长)` 将阴影窗口对齐到光空间网格。用返回值 `focus`、`radius`、`U`、`V` 和 `sun` 构建正交投影。绘制和采样同一张贴图须共用这组值。动态物体变化时也要更新贴图。
- 已有五山的 `grade.gz` 时，先解 gzip，再给 `decodeGrade` 传入解压后的 ArrayBuffer 或 Uint8Array。返回的 `rise(x,y)` 是加在原模型上的地形高差，`water(x,y)` 是水面网格采样。桥面和建筑接坡仍由项目自行处理。

## 按帧耗时控制画布大小

```js
import {createFrameSizer} from './wushan.mjs';

const sizeFor = createFrameSizer({compact: matchMedia('(pointer:coarse)').matches});
function resize(gl, moving, now) {
  const canvas = gl.canvas;
  if (!canvas.clientWidth || !canvas.clientHeight) return;
  const {width, height} = sizeFor(canvas.clientWidth, canvas.clientHeight, {moving, now});
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
  }
}
```

每块画布只创建一次控制器。用 CSS 固定显示尺寸，全场景绘制前调用 `resize`，`now` 使用动画帧时间戳（毫秒）。仅重绘水波时跳过。连续 6 帧超过 39 毫秒会降一档，连续 65 帧低于 25 毫秒会升一档。静止时恢复较高分辨率。可在创建时用 `maxDpr` 限制像素倍率，在采样时用 `riding: true` 切换到骑行的像素预算。

## 嵌入 WebGL 2

导入下列字符串。片元代码放在精度和 uniform 声明之后、`main` 之前。可直接参考 [demo.html](demo.html)。

| 导出 | 如何接入 |
| --- | --- |
| `fullscreenVS` | 完整顶点着色器。用 `gl.drawArrays(gl.TRIANGLES, 0, 3)`，片元侧接收 `in vec2 screenUV` |
| `wakeGLSL` | 声明 `uniform float elapsed`，单位秒。调用 `wake(水面坐标, 中心坐标, 前进单位向量, 相位, 扰动)`，前三项是 vec2，后两项是 float，返回有符号波幅 |
| `edgeGLSL` | 声明 `uniform sampler2D color` 与 `uniform vec2 pixel`，传入上一遍的颜色纹理和纹素尺寸。用 `resolveEdge(screenUV, texture(color, screenUV).rgb)` 处理斜边。纹理选线性过滤，边缘设为 CLAMP_TO_EDGE |

## 来源与核验

使用 Node.js 18 或以上版本运行 `node test.mjs`。另可运行 `node test.mjs /path/to/source/web/grade.gz`，对照原版的六组坐标（旧版快照中为 `web/source/web/grade.gz`）。

参考 [五山来信 16f7e83 网页源码包](https://raw.githubusercontent.com/KevinYoung-Kw/scau-wushan/16f7e8373e349635e036c6c3e1c952fe411b59b5/wushan-source.zip)，SHA-256 为 `06ab0f0fbc30d8715201624d66616138a64549097f7a45f3684d071b723409ce`；当前仓库源码在 `web/source/web/`。对照值取自包内 `source/web/src/` 的 `sun.js`、`gl.js` 的 loadLevel 与 cascade、`grade.js` 的 readGrade。三段着色器取自 `post.js`，测试逐段核对 SHA-256。工具增加了自定义地点、通用高度网格、输入检查和独立画布状态。

本工具的地形接口读取 2 米基础高度层。R74.4 的局部坡面、台阶和灯座另见网页源码包的 `source/web/src/detail744.js` 及同目录模块。完整网页把两层组合起来，构建和测试方法见包内《复建》（[历史快照](../../docs/archive/letters.md)中为 [`web/复建.md`](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/web/复建.md)）。

代码沿用 MIT，分发请保留版权和许可声明。演示不含校园地图、模型或第三方素材。
