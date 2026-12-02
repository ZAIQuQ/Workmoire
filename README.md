<p align="center"><img src="workspace/static/favicon.svg" width="48" height="48" alt=""></p>
<h1 align="center">Workmoire</h1>
<p align="center">自托管的论文阅读与研究笔记工作台。</p>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>
<p align="center"><a href="#快速开始">快速开始</a> · <a href="#文档">文档</a> · <a href="https://github.com/ZAIQuQ/Workmoire/releases">版本发布</a></p>

![Workmoire 论文阅读台，左侧是 PDF，右侧是带公式和待办的研究笔记](docs/images/paper-reading-desk.png)

## 用 Workmoire 做什么

- **读论文。** 上传 PDF，把原文和笔记并排打开。引用保留原文位置，回看时可以直接跳到对应页面。
- **写研究笔记。** 在富文本编辑器里写公式、可折叠代码块、表格和待办，用标签和文档链接串起相关资料。修改会自动保存，也可以从历史版本恢复。
- **分享选定的文档。** 为笔记生成只读链接，可设置密码和有效期。开启分享需单独配置阅读服务。

Workmoire 面向个人使用，文档和附件保存在自己的机器上。Codex 辅助整理默认关闭。

## 快速开始

安装 **Python 3.10–3.12** 和 Git 后，在终端运行以下命令。

```sh
git clone https://github.com/ZAIQuQ/Workmoire.git
cd Workmoire
WORKSPACE_HOST=127.0.0.1 python3 workspace_server.py
```

打开 [127.0.0.1:5200](http://127.0.0.1:5200)，按提示创建账号。数据默认保存在项目的 `data/` 目录。

## 文档

- [使用指南](docs/user-guide.md) · [论文阅读台](docs/reading-desk.md)
- [服务配置](docs/user-guide.md#run) · [Docker Compose](docs/user-guide.md#docker-compose) · [备份](docs/user-guide.md#backups) · [分享部署](docs/document-sharing.md)
- [参与开发](CONTRIBUTING.md) · [更新日志](CHANGELOG.md) · [安全说明](SECURITY.md)

[MIT 许可证](LICENSE) · [第三方授权](workspace/static/THIRD_PARTY_ASSETS.md)
