# 素材与模型资产归属声明（ASSETS）

本项目使用的《明日方舟》游戏美术、名称、数值表及视觉识别样本，著作权归 **上海鹰角网络科技有限公司（Hypergryph）** 及各自权利方所有。本项目为免费开源的玩家自制辅助计算工具，与鹰角网络无关，未获其认可或授权；权利方提出要求时将及时移除相关素材。

仓库根目录 `LICENSE`（Apache-2.0）**仅覆盖本项目源代码**，不覆盖下述游戏素材、解包数据或模型权重。

## 1. 视觉识别模型与赛季资产（`assets/runtime/`，不直接裸提交至主 Git 历史）

由 `tools/season-pipeline/sync-assets.py` 按 `assets/manifest.json` 同步与校验，构建/打包时随发布包输出到运行目录 `data/`：

| 资产路径 | 用途 | 来源与归属 |
| --- | --- | --- |
| `model/ocr/det.onnx`、`rec.onnx`、`keys.txt` | 本地中文/数字 OCR（PaddleOCR） | 源自 [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)（Apache-2.0），经 `LBEILC/StrongholdAssistant` / `bingyunhe/asp-assistant-arknights` 打包 |
| `garrison_board_refs.json` | 常规战场相机投影角点与地图颜色参考指纹 | 改编自 `bingyunhe/asp-assistant-arknights` 与 `LBEILC/StrongholdAssistant`（代码/结构 Apache-2.0，颜色样本取自游戏画面，归上海鹰角网络所有） |
| `garrison_maps.json` | 规程常规战场网格部署区域表 | 源自 `StrongholdAssistant` / `ArknightsGameData`；游戏数据归上海鹰角网络所有 |
| `covenant_bar_digits.json`、`covenant_ids.json` | 顶栏盟约层数二值字形模板与盟约名称映射 | 源自 `StrongholdAssistant`；游戏画面与字形归上海鹰角网络所有 |
| `field/tier-1.png` ~ `tier-6.png` | 棋盘与整备区干员等阶角标识别模板 | 源自 `StrongholdAssistant` / `ArknightsAssets2`；游戏美术归上海鹰角网络所有 |
| `strategy_portraits.json` | 61 个规程开局策略圆形灰度特征向量 | 源自 `StrongholdAssistant`；游戏美术归上海鹰角网络所有 |
| `sprite-model.onnx`、`sprite-model-classes.json` | 场上干员小人分类模型（MobileNetV3-Small）与类别表 | 源自 `StrongholdAssistant`（以 torchvision ImageNet 预训练权重微调，非商业用途；小人形象归上海鹰角网络所有） |
| `sprite-templates.bin.gz` | 场上干员及多皮肤小人蒙版模板包 | 源自 `StrongholdAssistant`（基于 PRTS Spine 离线渲染）；游戏美术归上海鹰角网络所有 |
| `equipment.json`、`operators.json`、`strategies.json` | 详情面板装备品质比对与识别候选元数据 | 源自 `StrongholdAssistant` / `ArknightsGameData`；游戏数据归上海鹰角网络所有 |

## 2. 规程计算数据与静态资源（`vendor/arkwei-core/`）

| 资产路径 | 用途 | 来源与归属 |
| --- | --- | --- |
| `vendor/arkwei-core/data.mjs`、`maps.mjs` | 规程 212 名干员、26 盟约、116 装备、61 策略与 12 常规战场参数 | 同步自 `ArkWei` 单一真源；游戏数据参数归上海鹰角网络所有 |
| `src/ui/assets/operators/`、`equipment/`、`strategies/`、`seaborn.png` | 离线头像、装备、策略与海嗣图标 | 来自 ArkWei 与赛季游戏资源，游戏美术归上海鹰角网络所有 |
| `src/ui/sandbox/dbData.mjs`、`opStats.mjs` | 规程数据库与模拟数值 | 随 ArkWei v1.1.0 同步，资料来源见 [PRTS 规程词条](https://prts.wiki/w/卫戍协议·规程) 与数据文件头 |
| `src/ui/assets/covenants/`、`src/ui/assets/battlefields/` | 盟约图标与战场缩略图（可选同步） | 源自 `ArkWei` / `ArknightsAssets2`；游戏美术归上海鹰角网络所有 |
| `src/ui/assets/skin/bond_on.png`、`bond_off.png` | 盟约圆形发光/未激活圆盘底图 | 源自 `StrongholdAssistant`（终端皮肤）；游戏美术归上海鹰角网络所有 |

## 3. 第三方运行库与安装工具

- **SkiaSharp**（MIT License，跨平台图像编解码与处理，支持 `osx-arm64` 与 `win-x64`）
- **Microsoft.ML.OnnxRuntime**（MIT License）
- **Microsoft.Web.WebView2**（Microsoft WebView2 SDK License）
- **Inno Setup 6**（Inno Setup License，见 `installer/LICENSE.InnoSetup.txt`）与 `ChineseSimplified.isl`

## 实况禁用与终端 DPS

- `data/ban-avatars.bin` 为本地头像特征。由 `scripts/ban-templates.py` 读取 StrongholdAssistant 的 `data/operator_avatars` 生成，遮掉等阶和禁用角标。默认头像源自 bingyunhe/asp-assistant-arknights 的 PRTS 头像，皮肤来自 yuanyan3060/ArknightsGameResource 的 avatar（62fe51e）。游戏美术归上海鹰角网络所有。截图只用于本地回放，不随包提供。
- `ui/sandbox/dps*.mjs`、`dpsV92/` 和 DPS 页面样式来自相邻 ArkWei 开发项目。V92 对应 2026-12-10 离线版，游戏数据为 ArknightsGameData 国服 V3_1_1（9a71210244df6a1db918b9637a43418c4727a5fd），终端补充模型由 ArkWei 提供。文件校验值见 `vendor/dps.sha256.json`。本地材料中未找到 V92 的独立再分发许可，公开发布前需核实授权。

## DPS 阵容卡背景

`src/ui/assets/dps/` 中 27 张精二背景来自 [PRTS](https://prts.wiki/) 的「立绘_干员名_2.png」，按干员面部位置裁切并转为 WebP。“暴躁铁皮”使用项目已有的 `assets/operators/char_618_acrbot.webp` 裁切。
