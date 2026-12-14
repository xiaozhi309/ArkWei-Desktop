# 构想预演 · ArkWei Desktop

《明日方舟》「卫戍协议：规程」的 Windows 侧栏助手。休整时，它会从游戏画面读出阵容，算出这一回合能叠多少层。想知道换个站位值不值，可以先在沙盒里挪人，再决定游戏里怎么摆。

**[下载 Windows x64 绿色版](https://github.com/xiaozhi309/ArkWei-Desktop/releases/download/v0.1.0/ArkWeiDesktop-v0.1.0-win-x64.zip)**　·　[所有版本与校验文件](https://github.com/xiaozhi309/ArkWei-Desktop/releases)　·　[网页版](https://arkwei.yinkuns7.top/)

适用于 Windows 10 / 11 x64 和《明日方舟》PC 官服客户端。绿色版已带运行环境和本赛季识别资源。

> 已经装了早期的 v0.1.0？这次沿用了原版本号，应用内检查更新不会提示。请退出助手，重新下载并解压到新文件夹。设置和保存的阵容会沿用。

## 第一次开局

1. **打开助手。** 把 ZIP 完整解压，双击根目录的 **构想预演.exe**。旁边的 `app`、`data`、`ui` 三个文件夹要留在原处。
2. **连上游戏。** 打开游戏，看侧栏顶端是否显示「已连接」。如果没有，点「未连接」，手动选《明日方舟》窗口。
3. **看一眼本局 BAN 位。** 在游戏里打开这页，等侧栏显示「本局信息 已识别」。这一步让助手知道本局的地图和盟约。
4. **回到休整画面。** 镜头停稳后，看「阵容识别结果」。先对上场人数和整备区，再检查干员、朝向和装备。想立刻刷新，按 **Alt + R**。

## 试一手新站位

比如你这回合想多叠几层「远见」，但又不想把整队拆开重摆。

- 在「实况」里看「远见」旁的 **+数字**，记下当前阵容预计能加多少层。
- 展开「最优站位」，选「远见」，点「一键寻优」。对照小棋盘上标出的干员，看看谁要挪格、谁只要转身。
- 如果推荐的位置会漏怪，去「叠层沙盒」点「载入实况」。把负责堵门的干员放回原位，再看损失了几层。

**最优站位仅提供叠层组合参考，不代表实战站位，请自行合理调整。** 沙盒里的操作不会改变游戏阵容。

| 想做什么 | 去哪里 |
| --- | --- |
| 修正认错的干员 | 在「实况」点干员，展开「上阵干员明细」修改身份和装备 |
| 调整朝向、精锐或转职 | 点干员后选方向，双击切换精锐，右键转职 |
| 比较吞噬顺序 | 打开「阿戈尔」，载入实况后试算 |
| 查干员、盟约和装备效果 | 打开「数据库」，输入名称搜索 |
| 挪开侧栏 | 点顶栏「贴靠」切到「自由」，拖标题栏移动，拖边角缩放 |

默认快捷键为 **Alt + Q** 显示或隐藏侧栏、**Alt + W** 切换宽屏工作台、**Alt + R** 立即识别。都可以在「设置」里改。

## 遇到问题

**显示已连接，阵容却没变？**  
「已连接」只表示找到了游戏窗口。保持游戏可见，等休整时的镜头动画结束，再按 Alt + R。仍没刷新就按 A 切换商店展开状态，再试一次。

**换了电脑，想带走预设？**  
退出助手，在资源管理器地址栏输入 `%AppData%\ArkWeiDesktop\`。把这个文件夹备份到新电脑的同一位置。里面有个人配置，请勿公开上传。

**想反馈识别错误？**  
点「设置 → 问题反馈」，写清地图、回合、商店是否展开，以及哪一格认错了。也可以到 [GitHub Issues](https://github.com/xiaozhi309/ArkWei-Desktop/issues) 附上遮去个人信息的截图。

<details>
<summary>开发、测试与打包</summary>

公开源码包含 Windows 宿主、画面识别、实况校对、叠层沙盒、阿戈尔模拟和数据库。发行包里的 DPS 模型、参数、基准数据及相关朝向推算未公开。自行构建的版本在伤害估算和部分装备加成上会有差异。

准备 Node.js 22、Python 3 和 .NET 8 SDK。Windows 桌面端还需要 WebView2。

```sh
npm run check:core
npm run test:js
dotnet test ArkWeiDesktop.sln -c Release
npm run dev:ui
```

打开 [本地预览](http://127.0.0.1:7996/src/ui/) 查看样例阵容。窗口捕获和实机识别需要 Windows 宿主。

如需补齐识别资源，用以下任一命令导入符合 `assets/manifest.json` 的赛季文件。

```sh
python3 tools/season-pipeline/sync-assets.py --source /path/to/runtime
python3 tools/season-pipeline/sync-assets.py --from-archive /path/to/runtime.zip
```

在 Windows 上用 PowerShell 7 运行 `pwsh -File scripts/package.ps1 -SkipInstaller` 生成绿色版和校验文件，输出到 `release/`。安装 Inno Setup 6 后，去掉 `-SkipInstaller` 可同时生成安装包。

</details>

## 致谢与许可

感谢 [ArkWei](https://arkwei.yinkuns7.top/) 提供规程计算核心，感谢 [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) 和 [ASP Assistant](https://github.com/bingyunhe/asp-assistant-arknights) 提供识别与窗口管理的实现参考。

项目源码采用 [Apache-2.0](LICENSE)。上游代码、游戏素材和识别模型的授权与归属见 [NOTICE](NOTICE) 和 [ASSETS.md](ASSETS.md)。本项目由玩家制作，与鹰角网络无关。
