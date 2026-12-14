# ArkWei Desktop · 卫戍协议桌面助手

ArkWei Desktop 是《明日方舟》「卫戍协议：规程」的 Windows 开源本地桌面伴随助手，也是一个盟约叠层收益计算器。支持 Windows 10/11 x64 与 PC 官服客户端。

## 快速上手

1. 启动游戏和助手，确认顶栏显示「已连接」。若未连接，点击连接状态选择游戏窗口。
2. 先进入「本局 BAN 位」页面，等助手读到地图和本局盟约，确认「本局信息」显示已识别。
3. 切回战场，在休整期等待「战场画面」显示已识别。对照棋盘检查位置、朝向和干员身份。

若一直待识别，请检查赛季资产是否齐全，并保持游戏窗口可见。WGC 捕获期间系统可能显示边框。

## 公开版范围

公开代码包含 Windows 宿主、画面识别流程、实况校对、叠层沙盒、阿戈尔吞噬模拟和规程数据库。DPS 计算模型、参数、基准数据及依赖模型的朝向推算未公开。公开版不提供终端伤害估算和木桩 DPS 优化，部分依赖模型的装备加成也不参与阿戈尔估算。

## 功能

- **贴边侧栏**。在实况、叠层沙盒、阿戈尔和规程数据库之间切换。展开宽屏工作台可调整捕获、快捷键和更新设置。
- **实况识别**。默认使用 Windows Graphics Capture（WGC），普通档每 2 秒自动识别一次。可在设置切换到高性能档（1 秒）或手动模式。点击「识别」或按 Alt+R 可立即读取画面。
- **就地校对**。点击干员，在棋盘下方改朝向、品质、特质、装备或身份。实况保留双击切换精锐和右键转职。
- **叠层与阿戈尔**。校对后到计算器点击「载入实况」即可独立试算，支持撤销。叠层页显示盟约与本回合收益。阿戈尔页支持吞噬模拟和站位优化。请核对实际朝向、练度与装备。
- **离线规程数据库**。检索干员、装备、盟约和策略。从详情页可将干员加入叠层整备区，或切换叠层策略。
- **最优站位对照**。内嵌迷你棋盘展示最优站位、高亮需要挪格或转向的干员，并列出预计层数和收益增量。
- **双渠道自动更新**。启动时自动检查更新，确认后下载、校验并退出安装。默认使用 GitHub，也支持 Mirror酱，Mirror酱须配置资源 ID。更新包校验 SHA-256，配置、预设和复盘统一保存在 `%AppData%\ArkWeiDesktop\`。

## 下载与安装

从 [GitHub Releases](https://github.com/xiaozhi309/ArkWei-Desktop/releases) 下载 Windows x64 版本。可用同一版本的 `SHA256SUMS.txt` 核对下载文件。

| 版本 | 使用方式 |
| --- | --- |
| 安装版 `ArkWeiDesktop-v*-setup.exe` | 免管理员权限安装。升级时先退出助手，再运行新版安装程序，即可在原安装位置覆盖程序文件。 |
| 绿色版 `ArkWeiDesktop-v*-win-x64.zip` | 解压后运行 `ArkWeiDesktop.exe`。升级时先退出助手，再用新版解压目录替换旧版程序目录。 |

两种版本共用 `%AppData%\ArkWeiDesktop\` 中的用户数据。覆盖安装和静默卸载会保留这些数据。交互式卸载也默认保留，只有主动确认才会删除。默认发布包自带 .NET 运行时，界面使用 Microsoft Edge WebView2 Runtime。画面识别需要配套赛季资产。

## 开发与打包

使用 Node.js 22、Python 3 和 .NET 8 SDK。仓库已包含计算核心和页面副本，首次构建无需同步外部仓库。Windows 桌面端还需要 WebView2。

```sh
npm run check:core
npm run test:js
dotnet test ArkWeiDesktop.sln -c Release
```

运行 `npm run dev:ui`，打开 `http://127.0.0.1:7996/src/ui/`，通过模拟宿主调试侧栏和工作台。浏览器预览使用样例阵容，窗口捕获和截图推理需要 Windows 宿主。需要识别资产时，将赛季资产目录或压缩包同步到 `assets/runtime/`，脚本会按 `assets/manifest.json` 校验文件。

```sh
python3 tools/season-pipeline/sync-assets.py --source /path/to/runtime
# 或从压缩包同步
python3 tools/season-pipeline/sync-assets.py --from-archive /path/to/runtime.zip
```

在 Windows 实机验证 WGC、贴边跟随、WebView2、全局热键及覆盖安装。使用 PowerShell 7 和 Inno Setup 6 生成发行包。

```powershell
pwsh -File scripts/package.ps1
```

产物位于 `release/`。可用 `-SkipInstaller` 只生成绿色版与校验清单。发版工作流可通过仓库的 `RUNTIME_ASSETS_URL` secret 或变量加载赛季资产。未配置时仍可打包，可使用静态沙盒和收益计算。

## 开源许可与致谢

本项目源码采用 Apache-2.0，保留上游许可证与归属声明。游戏美术、数据及识别模型各有其权属和使用条款，见 [LICENSE](LICENSE)、[NOTICE](NOTICE) 和 [ASSETS.md](ASSETS.md)。

感谢 `ArkWei` 提供规程计算核心，以及 [LBEILC/StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) 与其上游项目提供识别、窗口跟随、更新和安装器实现参考。

本项目为玩家自制工具，与上海鹰角网络科技有限公司（Hypergryph）无关，未获其授权或背书。
