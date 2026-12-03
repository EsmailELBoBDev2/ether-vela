"""Generate the mock disc's original art and audio/video (Pillow 10.1+ and FFmpeg/libx264)."""
import math
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import wave

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / "fixtures" / "disc"
ROOT.mkdir(parents=True, exist_ok=True)
DVD = ["Play Movie", "Scene Selection", "Bonus Feature", "Exit", "Chapter 1", "Chapter 2", "Back"]
HDMV = ["Play Movie", "Scene Selection", "Exit", "Chapter 1", "Chapter 2", "Back", "Resume", "Top Menu"]


def font(size):
    return ImageFont.load_default(size=size)


def atlas(name, labels, width, height, colors):
    image = Image.new("RGBA", (width * 4, height * len(labels)))
    draw = ImageDraw.Draw(image)
    for row, label in enumerate(labels):
        for column in range(4):
            x, y = column * width, row * height
            fill, border = colors[column]
            draw.rounded_rectangle((x + 1, y + 1, x + width - 2, y + height - 2),
                                   radius=height // 5, fill=fill, outline=border, width=2)
            if column:
                draw.polygon([(x + 14, y + height * .35), (x + 14, y + height * .65),
                              (x + 24, y + height * .5)], fill=border)
            draw.text((x + 36, y + height / 2), label, anchor="lm", font=font(round(height * .42)),
                      fill="#f6f6ef")
    image.save(ROOT / f"{name}.png", optimize=True)


atlas("dvd-buttons", DVD, 260, 42,
      [("#1b1828dd", "#9c6054"), ("#742c2aee", "#ffd78c"), ("#742c2aee", "#ffd78c"), ("#8b4018ff", "#ffffff")])
atlas("hdmv-buttons", HDMV, 490, 84,
      [("#122239e8", "#38708c"), ("#12586aff", "#57e4e2"), ("#216878ff", "#b3ffce"), ("#246b40ff", "#ebffad")])


def scene(size, eyebrow, title, palette, phase=0):
    w, h = size
    image = Image.new("RGB", size, palette[0])
    draw = ImageDraw.Draw(image)
    for i in range(24):
        offset = int(w * (.48 + i * .035 + .03 * math.sin(phase + i * .19)))
        draw.line((offset, 0, offset - w // 4, h), fill=palette[1], width=max(1, w // 360))
    draw.text((w * .08, h * .10), eyebrow, font=font(round(w * .026)), fill=palette[2])
    draw.text((w * .08, h * .16), title, font=font(round(w * .071)), fill="#f6f6ef")
    return image


dvd_colors = ("#28202c", "#653c3e", "#ffc082")
hdmv_colors = ("#0d1e31", "#214968", "#7ae6eb")


def dvd(phase):
    return scene((720, 480), "DVD  /  MAIN MENU", "Copper Horizon", dvd_colors, phase)


dvd(0).save(ROOT / "dvd-still.png", optimize=True)
scene((1920, 1080), "BLU-RAY  /  HDMV", "Blue Meridian", hdmv_colors).save(ROOT / "hdmv-still.png", optimize=True)


def encode(path, size, seconds, draw_frame, *output):
    fps = 24
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{size[0]}x{size[1]}",
            "-framerate", str(fps), "-i", "-", "-c:v", "libx264", "-threads", "2",
            "-pix_fmt", "yuv420p", "-preset", "fast", "-crf", "24", "-g", str(fps),
            "-map_metadata", "-1", *output, str(path)]
    with subprocess.Popen(args, stdin=subprocess.PIPE) as proc:
        for index in range(seconds * fps):
            proc.stdin.write(draw_frame(math.tau * index / (seconds * fps)).tobytes())
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError(f"FFmpeg failed for {name}")


encode(ROOT / "dvd-loop.mp4", (720, 480), 3, dvd, "-movflags", "+faststart")
encode(ROOT / "feature.mp4", (640, 360), 8,
       lambda phase: scene((640, 360), "VELA DISC FIXTURE  /  FEATURE", "The Crossing", hdmv_colors, phase),
       "-movflags", "+faststart")


def stream_frame(phase):
    image = scene((640, 360), "BLU-RAY  /  SERVER-RENDERED", "Prism Station", hdmv_colors, phase)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((50, 155, 270, 209), radius=12, fill="#12586a", outline="#57e4e2", width=3)
    draw.text((70, 182), "Play Movie", anchor="lm", font=font(25), fill="#f6f6ef")
    return image


with TemporaryDirectory(dir=ROOT) as tmp:
    folder = Path(tmp)
    encode(folder / "bdj.m3u8", (640, 360), 1, stream_frame,
           "-bf", "0", "-f", "hls", "-hls_time", "1", "-hls_segment_type", "fmp4",
           "-hls_flags", "independent_segments", "-hls_fmp4_init_filename", "bdj-init.mp4",
           "-hls_segment_filename", str(folder / "segment-%d.m4s"))
    (folder / "bdj-init.mp4").replace(ROOT / "bdj-init.mp4")
    (folder / "segment-0.m4s").replace(ROOT / "bdj-segment.m4s")


def tone(name, frequency):
    with wave.open(str(ROOT / name), "wb") as output:
        output.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        frames = 1600
        for i in range(frames):
            sample = int(4000 * math.sin(math.tau * frequency * i / 16000) * math.sin(math.pi * i / frames) ** 2)
            output.writeframesraw(sample.to_bytes(2, "little", signed=True))


tone("select.wav", 440)
tone("activate.wav", 660)
