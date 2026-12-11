# 午夜抬棺

一款黑白版画风格的同屏双人合作物理游戏。两位抬棺人需要配合移动、跳跃和蹲行，护送遗体穿过沼泽、山道、墓园与古镇，共有 24 个关卡。

**[立即游玩](https://bright-peng.github.io/midnight-pallbearers/)**

## 操作

| 操作 | 后方 P1 | 前方 P2 |
| --- | --- | --- |
| 移动 | `A` / `D` | `←` / `→` |
| 抬高 / 蹲下 | `W` / `S` | `↑` / `↓` |
| 跳跃 | `Space` / `E` | `Enter` / 右 `Shift` / `L` |
| 松手、拾取或放下 | `F` | `K` |

- 两人需要协调步伐；拉开距离过大时，棺材会脱手。
- 遗体掉出后，可以先松开棺材，再靠近遗体拾起并放回棺中。
- `R` 回到最近的引魂灯，`Shift + R` 重开本关，`Esc` 打开或关闭选关界面，`M` 开关背景音乐。选关时游戏暂停。
- 手机和平板可使用屏幕上的多点触控按钮；手机竖屏时游戏暂停，横置设备后继续。

## 远程双人联机

从[在线页面](https://bright-peng.github.io/midnight-pallbearers/)选择「远程双人联机」。一人创建房间，把邀请链接发给另一人；对方打开链接并点击「加入房间」，连接后即可开始。电脑和手机可以任意组合，手机请横屏。

- 房主控制后方 P1，伙伴控制前方 P2。联机时双方电脑都可以使用 `WASD` 或方向键移动、蹲下，`Space` 跳跃，`F` 拾放；手机使用屏幕两侧按钮。
- 房主负责计算游戏状态。任一玩家断线、切到后台、打开选关或手机转成竖屏时，游戏会暂停；连接恢复并回到横屏后继续。房主断线后，房间最多等待约 15 分钟；同一标签页刷新后重新加入，可恢复最近一次保存的进度。
- 音乐和音效各自独立开关，手机浏览器需要先点击游戏按钮才能播放声音。
- 房间链接相当于邀请，请只分享给一起玩的伙伴。游戏进度仍保存在各自的浏览器中。

## 进度与本地运行

通关星级保存在当前浏览器中；引魂灯检查点只在当前页面会话中有效，刷新后需要重新开始。新版关卡已重新编排，旧版星级不会自动带入，旧记录仍留在原浏览器中。

游戏无需安装依赖或构建，直接用浏览器打开 `fallbearers_the_abyss.html` 即可。若已安装 Node.js，可运行以下回归检查：

```sh
node tests/physics.test.mjs
node tests/audio.test.mjs
node tests/room.test.mjs
node tests/online.test.mjs
```

`index.html` 是 GitHub Pages 的入口，游戏代码、画面和音效在 HTML 文件中；`multiplayer/` 是 Cloudflare Workers 房间中继，使用免费方案支持的 SQLite Durable Objects。若部署到其他 Cloudflare 账户，在 `multiplayer/` 目录运行 `npx wrangler@4 login` 和 `npx wrangler@4 deploy`，并将游戏 HTML 中的 `ROOM_SERVER` 更新为新的 Worker 地址。
