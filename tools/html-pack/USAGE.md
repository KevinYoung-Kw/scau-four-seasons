# 给小游戏打包

把同一个游戏做成两份。发给朋友用 `offline.html`，双击可玩。部署到静态站用 `static/`，浏览器按需取资源，改一张贴图只需换掉对应的数据文件和入口页。

工具取自五山来信网页的 `build_online.py` 和 `src/direct.js` 的资源分发做法。[网页源码快照](https://raw.githubusercontent.com/KevinYoung-Kw/scau-wushan/16f7e8373e349635e036c6c3e1c952fe411b59b5/wushan-source.zip)中还有校园特有的路网、车辆和着色器。要复建整套校园请看[复建指南](https://github.com/KevinYoung-Kw/scau-wushan/blob/main/docs/REBUILD.md)。

## 一分钟试玩

在仓库根目录运行，使用 Python 3.10+，无需安装第三方包。使用独立工具 ZIP 时，在解压出的 Wushan-Tools 目录运行以下命令，去掉路径开头的 `tools/`。

```sh
python3 tools/html-pack/pack.py tools/html-pack/demo --out Wushan-game
```

打开 `Wushan-game/offline.html`，从紫荆桥开始，选择下一站。修改 `demo/assets/walk.json` 可以添加自己的地点和故事。重新打包时换一个新目录，原来的文件会保留。

要测试按需分发，在终端运行下面的命令，访问 [本机试玩](http://127.0.0.1:8000/)。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory Wushan-game/static
```

## 接入自己的游戏

1. 准备项目目录，放入 UTF-8 的 `index.html` 和 `assets/`。游戏逻辑、样式可直接写进页面。把模型、纹理、地图等放在 `assets/` 下，允许子目录。该目录只放要公开的资料。
2. 在页面的游戏脚本前单独放一次 `<!--WUSHAN-ASSETS-->`。用 `WushanAssets` 按相对资源名读取。已有的外链、CSS 地址、ES 模块依赖和 `fetch` 调用不会自动改写。
3. 运行 `python3 tools/html-pack/pack.py my-game --out build-01`。加 `--mode offline` 或 `--mode static` 可只输出一种。

```html
<!--WUSHAN-ASSETS-->
<script type="module">
  const assets = WushanAssets;
  const map = await assets.json('levels/01.json');
  const mesh = await assets.bytes('models/tree.bin'); // Uint8Array
  const texture = await createImageBitmap(await assets.blob('leaf.webp', 'image/webp'));
  console.log(map, mesh.byteLength, texture.width);
</script>
```

还可以用 `keys()` 列出资源，`await text(name)` 读取着色器源码。若要接入[五山渲染算子](../wushan-render/USAGE.md)，把自己的可信副本 `wushan.mjs` 放入 `assets/`。在模块脚本中这样取得春季正午的太阳方向。这个例子适合没有其他相对导入的独立模块。

```js
const url = URL.createObjectURL(await WushanAssets.blob('wushan.mjs', 'text/javascript'));
try {
  const { solarPosition } = await import(url);
  console.log(solarPosition(0, 12 * 60));
} finally {
  URL.revokeObjectURL(url);
}
```

## 大小、兼容和发布

- 相同内容在单个版本内只存一份。原文件至少 512 字节、gzip 后节省超过 10% 才压缩。离线版用 Base64 内嵌，编码会增加约三分之一体积。大型游戏建议用静态版。
- 使用支持 Web Crypto 的现代浏览器，静态版请通过 HTTPS 或本机地址访问。缺少 `DecompressionStream` 的浏览器可在打包时加 `--no-gzip`。离线版要在断网后测试一次，确认游戏本身没有请求外部资源。
- 只部署 `static/` 中的文件。`data/` 下的文件名是打包字节的 SHA-256，可长期缓存。入口页建议每次重新验证。不要给预压缩的 `.bin` 手工设置 `Content-Encoding: gzip`，解压由加载器完成。校验用于发现资源损坏，页面本身应来自可信来源。
- 复制工具时保留 `pack.py`、`loader.js` 和 [LICENSE-MIT](LICENSE-MIT)。生成的页面已带工具的 MIT 声明，其他素材请按各自许可署名。
- 在仓库根目录执行 `python3 tools/html-pack/test_pack.py -v`。安装 Node.js 20+ 后，还会运行 JavaScript 测试，验证离线读取、请求合并和损坏检测。
