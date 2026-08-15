<p align="center">
  <img src="hub/tts_hub/static/assets/aviary-logo.svg" width="96" alt="Aviary logo">
</p>

<h1 align="center">Aviary</h1>

<p align="center"><b>把优秀的开源 TTS 引擎都跑在你的 Mac 上,一个总机统一调度。</b></p>

<p align="center">
  <img src="docs/screenshots/desktop.png" width="76%" alt="Aviary — 引擎页(桌面,浅色)">
  <img src="docs/screenshots/mobile.png" width="20.5%" alt="Aviary — Studio(移动端,深色)">
</p>

Aviary 是 Apple Silicon 上的本地语音合成(TTS)引擎自托管管理台。一个 hub
进程(管理面 + WebUI,`:5050`)监督多个引擎 worker 进程,每个引擎跑在自己
独立的 [uv](https://docs.astral.sh/uv/) venv 里——因为这些引擎的 Python
依赖互不兼容。所有 worker 讲同一套 OpenAI 风格 HTTP 契约、端口固定:
能调一个引擎的客户端,就能调所有引擎。

[English →](README.md) · 协议:[MIT](LICENSE)(代码——模型权重各有各的
协议,见下文)

- **WebUI**:启停/监控引擎(实时日志、内存、RTF)、生成并下载语音、
  用参考音频克隆音色、多引擎 A/B 并排对比、浏览历史。桌面 + 移动端
  (PWA),明暗双主题。
- **引擎即插件**:一个目录 + 一份清单 + 约 60 行适配器。UI 由每个引擎
  自述的 capabilities 渲染——加引擎不改一行前端代码。
- **对内存友好**:引擎按需启动(生成请求会自动拉起引擎),空闲超时自动
  卸载。

## 支持的引擎

全部经过端到端验证(whisper 转写回验)。RTF = 合成耗时 ÷ 音频时长,
Apple Silicon 实测;越小越快,< 1 即快于实时。

| 引擎 | 官方仓库 | 端口 | 运行时 | 音色范式 | RTF |
|---|---|---|---|---|---|
| **VoxCPM2** | [OpenBMB/VoxCPM](https://github.com/OpenBMB/VoxCPM) | 5077 | [mlx-audio](https://github.com/Blaizzy/mlx-audio),8-bit | 描述音色 + 克隆 | ~0.44 |
| **MOSS-TTS-Nano** | [OpenMOSS/MOSS-TTS-Nano](https://github.com/OpenMOSS/MOSS-TTS-Nano) | 5075 | mlx-audio | 克隆(+ 旧版 `/api/generate` 方言) | ~1.5 |
| **MeloTTS** | [myshell-ai/MeloTTS](https://github.com/myshell-ai/MeloTTS) | 5065 | PyTorch CPU(Py3.11) | 固定预置(中英混读、英文口音) | ~0.48 |
| **Qwen3-TTS**(1.7B Base) | [QwenLM/Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) | 5051 | mlx-audio,8-bit | 默认音色 + 3 秒克隆¹ | 热 ~0.24 |
| **IndexTTS2** | [index-tts/index-tts](https://github.com/index-tts/index-tts) | 5052 | [mlx-indextts](https://github.com/solar2ain/mlx-indextts),8-bit | 克隆 + 8 种情绪控制 | ~1.4 |
| **GPT-SoVITS**(v2ProPlus) | [RVC-Boss/GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS) | 5053 | 官方 `api_v2.py`,PyTorch CPU(Py3.10) | 克隆(微调离线做) | ~0.39 |
| **F5-TTS** | [SWivid/F5-TTS](https://github.com/SWivid/F5-TTS) | 5054 | [f5-tts-mlx](https://github.com/lucasnewman/f5-tts-mlx) | 克隆¹ | ~0.54 |
| fake | —(测试音,Aviary 自带) | 5099 | 无 | 预置 + 克隆 | — |

¹ Qwen3-TTS 与 F5-TTS 的克隆需要参考音的转录文本;缺失时 WebUI 会提示。

**模型权重的协议与本仓库代码的 MIT 协议是两回事。** MeloTTS 和 GPT-SoVITS
全链 MIT;MOSS-TTS-Nano、Qwen3-TTS 权重为 Apache-2.0;**IndexTTS2 权重
非商用**(商用需书面授权);**F5-TTS 权重为 CC-BY-NC**;VoxCPM2 见其
model card。商用前请自查上游协议。

## 环境要求

- Apple Silicon Mac(在 128 GB 统一内存机器上验证;几个引擎同时常驻会占
  5–20 GB——空闲自动卸载可以兜住)
- [uv](https://docs.astral.sh/uv/)(管理所有 Python 版本与 venv,全程
  不碰 pip)
- PATH 上有 `ffmpeg`(`brew install ffmpeg`)——mp3 编码 + 上传归一化
- 各引擎的额外依赖只在你用到它时装一次:MeloTTS 需要
  `brew install mecab`;GPT-SoVITS 需要 `brew install cmake`(每个引擎的
  `engine.toml` 里 `[install]` 段有要求；Aviary 会在首次 `uv sync` 前检查，
  并明确打印缺失依赖的安装命令)

## 安装

```bash
git clone https://github.com/leoli-dev/aviary.git
cd aviary
cd hub && uv sync && cd ..     # hub 自己的 venv——唯一需要手动装的东西
```

安装到此为止。引擎依赖和模型权重**不会**预先下载:第一次启动某个引擎时,
hub 自动建它的 venv(`uv sync`)、跑一次性安装步骤,模型在首次加载时从
Hugging Face 下载。每个引擎首次需要几分钟,仅此一次。

## 启动 / 关闭 WebUI

```bash
./scripts/hub.sh start      # hub + WebUI 在 http://localhost:5050
./scripts/hub.sh status     # hub 进程 + 各引擎状态
./scripts/hub.sh logs       # 追踪 hub 日志
./scripts/hub.sh stop
```

也可以前台运行:`cd hub && uv run aviary`(Ctrl-C 停止)。停掉 hub 会
连带停掉所有引擎 worker。

想开机自启,仓库带了 launchd 配置
[`deploy/com.aviary.hub.plist`](deploy/com.aviary.hub.plist),安装命令在
文件头部注释里。

默认 `config.toml` 绑定 `0.0.0.0`,局域网内其他设备(比如你的 iPhone)
可直接打开 `http://<mac主机名>:5050`——WebUI 自适应且可作为 PWA 安装。
只想本机访问就改绑 `127.0.0.1`。

**访问控制**默认关闭:能连到这个端口的人都能生成音频、改配置。如果 hub 会
暴露到不完全可信的网络,设一个令牌:

```toml
[hub]
auth_token = "一串足够长的随机字符"   # 生成:openssl rand -hex 24
```

此后所有 `/api/*` 都需要 `Authorization: Bearer <令牌>`,WebUI 会在每个
浏览器上要求输入一次。发不了请求头的通道(SSE、`<audio>` 播放、下载链接)
改用 `?token=`——代价是令牌会进 hub 的访问日志,而该日志与明文令牌本来就在
同一台机器上。令牌只能在 `config.toml` 里改,不能通过它所保护的 API 修改,
WebUI 也永远看不到它的值。

## 使用

1. **Engines** 页——启动引擎(也可以不启:生成请求会自动拉起)。每张
   卡片有状态、内存、RTF、实时日志和配置面板。
2. **Studio**——选引擎;音色选项和参数滑杆来自引擎自述。输入文本、
   Generate、试听、下载。打开 **A/B compare** 可把同一段文本发给多个
   引擎并排对比。
3. **Voices**——上传一段 3–30 秒干净人声(记得配转录!),之后在任何
   支持克隆的引擎里复刻这个音色。
4. **History**——所有生成留档:重听、重新下载、载回 Studio。

## API

WebUI 能做的一切都是普通 HTTP。

**Hub API**(`:5050`)——引擎生命周期、生成任务、参考音、历史、配置。
交互式文档在 [`http://localhost:5050/docs`](http://localhost:5050/docs)。
最常用的:

```bash
# 提交生成(202 + job id;引擎没启动会自动拉起)
curl -X POST localhost:5050/api/generate -H 'content-type: application/json' \
  -d '{"engine": "voxcpm", "text": "你好,这里是 Aviary。", "response_format": "wav"}'

# 轮询,然后下载
curl localhost:5050/api/jobs/<job_id>
curl -o out.wav "localhost:5050/api/jobs/<job_id>/audio?download=true"
```

**Worker API**(每引擎一个,端口见上表)——所有 worker 讲同一套统一契约:

| 端点 | 作用 |
|---|---|
| `GET /` | 健康检查——2xx 表示模型已加载 |
| `GET /capabilities` | 音色范式、参数 schema、语言、格式 |
| `POST /v1/audio/speech` | OpenAI 风格合成:JSON 进、裸音频字节出(带 `X-Audio-Duration` / `X-Sample-Rate` 头) |
| `POST /clone` | multipart 克隆:`text` + `reference_audio` 文件 + 可选 `prompt_text` 转录 |

```bash
# 直连 worker,不经 hub
curl -X POST localhost:5077/v1/audio/speech -H 'content-type: application/json' \
  -d '{"input": "直连引擎测试。", "response_format": "wav"}' -o direct.wav

# 克隆
curl -X POST localhost:5077/clone \
  -F text="用克隆的音色说这句话。" \
  -F reference_audio=@voice.wav -F prompt_text="voice.wav 里说的原话" -o clone.wav
```

**OpenAPI 文档**:每个运行中的 worker 都在
`http://localhost:<端口>/docs` 提供 Swagger UI,`/openapi.json` 提供
规范文件。所有引擎的静态副本收录在 [`docs/api/`](docs/api/) 下——每引擎
一份 `<engine>.openapi.json`,其中 `/capabilities` 的响应示例就是该引擎
的真实参数表。改了适配器后重新生成:

```bash
uv run --project hub python scripts/export_openapi.py           # 重新生成全部引擎文档
uv run --project hub python scripts/export_openapi.py --check   # CI 执行的漂移检查
```

适配器都是懒加载模型库,所以这条命令不需要任何引擎 venv。也可以在单个引擎
目录里手动导出:`uv run --no-sync python -m tts_hub_sdk.export_openapi adapter:MyEngine`。

有历史客户端的引擎还挂了方言路由——MOSS-TTS-Nano 保留上游的 multipart
`POST /api/generate`(base64 JSON 响应),也包含在它的 OpenAPI 文档里。

## 添加引擎

一个引擎 = `engines/` 下的一个目录、三个文件。照抄
[`engines/fake/`](engines/fake/) 这个可运行的模板即可。

**1. `engine.toml`**——清单:

```toml
[engine]
name = "myengine"
title = "My Engine"
port = 5058
backend = "mlx"                 # 展示用标签
python = "3.12"                 # uv 自动提供
module = "adapter:MyEngine"     # adapter.py 里的类
autostart = false
idle_unload_min = 30            # 0 = 常驻

[install]                        # 可选,首次启动的一次性步骤
brew = ["cmake"]                 # 首次 uv sync 前自动预检
post = ["python -m something_download"]   # 在新 venv 里执行
```

**2. `pyproject.toml`**——引擎自己的依赖 + 共享 SDK:

```toml
[project]
name = "tts-engine-myengine"
requires-python = ">=3.12"
dependencies = ["some-tts-lib", "tts-hub-sdk"]

[tool.uv.sources]
tts-hub-sdk = { path = "../../sdk", editable = true }
```

**3. `adapter.py`**——一个类:

```python
class MyEngine:
    capabilities = {
        "engine": "myengine",
        "voice_modes": ["preset_list", "reference_audio"],  # UI 提供的音色方式
        "voices": [{"id": "alto", "label": "Alto"}],
        "languages": ["zh", "en"],
        "params": [   # 会变成 Studio 里的滑杆/下拉,SDK 负责宽松解析
            {"name": "speed", "type": "float", "min": 0.5, "max": 2.0,
             "default": 1.0, "step": 0.05, "label": "语速"},
        ],
        "formats": ["wav", "mp3"],
        "sample_rate": 24000,
        "max_chunk_chars": 400,   # 超长文本由 hub 分块;0 = 引擎自己处理
    }

    def load(self) -> None:
        ...  # 阻塞式模型加载;在推理线程上只跑一次

    def synthesize(self, text, params, ref_audio=None, ref_text=None):
        ...  # 返回 (波形 ndarray, 采样率)
```

然后 **Settings → Rescan engines**(或重启 hub)。首次 Start 会建 venv、
跑 `install.post`、下载权重——前端零改动:表单由 `capabilities` 渲染。

**删除引擎**:先停止,删掉(或移走)目录,重扫。**只隐藏不删文件**:
在引擎配置面板里点 *Disable engine*。

## 配置(两层)

引擎**默认值**在各自的 `engines/<id>/engine.toml`(见上)。你的**覆盖**
在仓库根目录 `config.toml`,由设置页写入,也可手改:

```toml
[hub]
host = "0.0.0.0"        # 127.0.0.1 = 仅本机
port = 5050
max_upload_mb = 100

[engines.melotts]
port = 5066             # 覆盖清单默认端口
autostart = true
idle_unload_min = 0     # 常驻
enabled = false         # 从 Studio 隐藏但不删文件
env = { MELO_LANG = "ZH" }   # worker 环境变量——模型变体在这里指定
```

优先级:`config.toml` > `engine.toml`。对运行中引擎的覆盖在下次启动生效。
模型选择通过各适配器读取的环境变量指定(`VOXCPM_MODEL`、
`QWEN3_TTS_MODEL`、`INDEXTTS_MODEL`、`F5_MODEL`、`MOSS_MODEL`、
`MELO_LANG`——见各 `adapter.py` 文件头)。

## 目录结构

```
hub/        管理面:进程监督、SSE、任务、SQLite、WebUI(Py3.12)
sdk/        tts_hub_sdk——worker 公共层:统一 HTTP 契约、参数宽松解析、
            wav/mp3 编码、单线程推理执行器、孤儿进程自杀、OpenAPI 导出
engines/    每引擎一个目录(清单 + pyproject + 适配器)
docs/api/   静态 OpenAPI 文档,每引擎一份
scripts/    hub.sh 启停/状态/日志
deploy/     hub 的 launchd 配置
config.toml hub 设置 + 每引擎覆盖
data/       运行时数据(git 忽略):音频、参考音、日志、hub.db
```

## 致谢

Aviary 站在各引擎上游团队和 Apple Silicon 运行时的肩膀上:
[mlx-audio](https://github.com/Blaizzy/mlx-audio)、
[mlx-indextts](https://github.com/solar2ain/mlx-indextts)、
[f5-tts-mlx](https://github.com/lucasnewman/f5-tts-mlx),以及
[GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS) 自带的 API server。
