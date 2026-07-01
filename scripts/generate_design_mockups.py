from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "design-mockups"
ASSETS = ROOT / "public" / "assets" / "agents"
OUT.mkdir(parents=True, exist_ok=True)

W, H = 1440, 1024
INK = "#151515"
PAPER = "#fffcef"
PAPER_DEEP = "#fff3b2"
MINT = "#6ee7bc"
MINT_SOFT = "#c9ffe8"
PINK = "#ff547f"
PINK_SOFT = "#ffd4df"
BLUE = "#9fe2ff"
BLUE_SOFT = "#d8f5ff"
YELLOW = "#fff06a"
MUTED = "#645f52"
WHITE = "#ffffff"

FONT_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"


def font(size, bold=False):
    path = FONT_BOLD if bold and Path(FONT_BOLD).exists() else FONT_REG
    return ImageFont.truetype(path, size)


F10 = font(10)
F12 = font(12)
F14 = font(14)
F16 = font(16)
F18 = font(18, True)
F22 = font(22, True)
F24 = font(24, True)
F28 = font(28, True)
F38 = font(38, True)


def text_size(draw, text, fnt):
    if hasattr(draw, "textbbox"):
        box = draw.textbbox((0, 0), text, font=fnt)
        return box[2] - box[0], box[3] - box[1]
    return draw.textsize(text, font=fnt)


def dotted_bg(draw):
    for x in range(0, W, 14):
        for y in range(0, H, 14):
            draw.ellipse((x, y, x + 2, y + 2), fill="#ddcf94")


def fill_round_rect(draw, box, radius, fill):
    x1, y1, x2, y2 = [int(v) for v in box]
    radius = max(0, min(int(radius), (x2 - x1) // 2, (y2 - y1) // 2))
    if radius <= 0:
        draw.rectangle((x1, y1, x2, y2), fill=fill)
        return
    draw.rectangle((x1 + radius, y1, x2 - radius, y2), fill=fill)
    draw.rectangle((x1, y1 + radius, x2, y2 - radius), fill=fill)
    d = radius * 2
    draw.pieslice((x1, y1, x1 + d, y1 + d), 180, 270, fill=fill)
    draw.pieslice((x2 - d, y1, x2, y1 + d), 270, 360, fill=fill)
    draw.pieslice((x2 - d, y2 - d, x2, y2), 0, 90, fill=fill)
    draw.pieslice((x1, y2 - d, x1 + d, y2), 90, 180, fill=fill)


def round_rect(draw, box, radius, fill, outline=None, width=1):
    if outline and width > 0:
        fill_round_rect(draw, box, radius, outline)
        x1, y1, x2, y2 = [int(v) for v in box]
        inner = (x1 + width, y1 + width, x2 - width, y2 - width)
        fill_round_rect(draw, inner, max(0, radius - width), fill)
    else:
        fill_round_rect(draw, box, radius, fill)


def shadow_rect(draw, box, fill, radius=10, width=3, shadow=5):
    x1, y1, x2, y2 = box
    round_rect(draw, (x1 + shadow, y1 + shadow, x2 + shadow, y2 + shadow), radius, INK)
    round_rect(draw, box, radius, fill, outline=INK, width=width)


def line(draw, box, fill=WHITE, width=2, radius=8):
    round_rect(draw, box, radius, fill, outline=INK, width=width)


def badge(draw, xy, text, fill=MINT, fnt=F12, pad_x=10, h=28):
    x, y = xy
    tw, th = text_size(draw, text, fnt)
    w = tw + pad_x * 2
    round_rect(draw, (x + 2, y + 3, x + w + 2, y + h + 3), h // 2, INK)
    round_rect(draw, (x, y, x + w, y + h), h // 2, fill, outline=INK, width=2)
    draw.text((x + pad_x, y + (h - th) / 2 - 1), text, fill=INK, font=fnt)
    return x + w


def label(draw, xy, text, fnt=F22, fill=YELLOW):
    x, y = xy
    tw, th = text_size(draw, text, fnt)
    draw.rectangle((x, y + 3, x + tw + 12, y + th + 8), fill=fill)
    draw.text((x + 6, y), text, fill=INK, font=fnt)


def wrap_text(draw, text, x, y, max_w, fnt, fill=INK, line_gap=6, max_lines=4):
    words = list(text)
    lines = []
    cur = ""
    for ch in words:
        test = cur + ch
        if text_size(draw, test, fnt)[0] <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = ch
        if len(lines) >= max_lines:
            break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    for i, ln in enumerate(lines[:max_lines]):
        if i == max_lines - 1 and len("".join(lines)) < len(text):
            ln = ln[:-1] + "..."
        draw.text((x, y + i * (fnt.size + line_gap)), ln, fill=fill, font=fnt)


def paste_agent(img, name, center, size):
    p = ASSETS / f"{name}.png"
    agent = Image.open(p).convert("RGBA")
    agent.thumbnail(size, Image.Resampling.LANCZOS)
    x = int(center[0] - agent.width / 2)
    y = int(center[1] - agent.height / 2)
    img.alpha_composite(agent, (x, y))


def nav(draw, x, y, h, active):
    shadow_rect(draw, (x, y, x + 108, y + h), WHITE, radius=10, width=3, shadow=4)
    label(draw, (x + 18, y + 20), "AI", F28, PINK)
    items = [("CEO", "CEO"), ("Runs", "运行"), ("Ship", "交付"), ("KB", "知识"), ("Me", "个人")]
    cy = y + 92
    for key, text in items:
        fill = YELLOW if key == active else WHITE
        line(draw, (x + 12, cy, x + 96, cy + 46), fill=fill, width=2, radius=8)
        draw.text((x + 26, cy + 12), text, fill=INK, font=F14)
        cy += 58


def topbar(draw, title, subtitle):
    shadow_rect(draw, (132, 18, 1418, 96), PAPER_DEEP, radius=12, width=3, shadow=5)
    badge(draw, (154, 36), "AI NATIVE SMB DELIVERY KIT", PINK)
    draw.text((410, 30), title, fill=INK, font=F38)
    draw.text((410, 72), subtitle, fill=INK, font=F14)
    line(draw, (1230, 36, 1340, 72), WHITE, width=2, radius=8)
    draw.text((1254, 44), "导出", fill=INK, font=F14)
    line(draw, (1352, 36, 1400, 72), YELLOW, width=2, radius=8)
    draw.text((1360, 44), "手册", fill=INK, font=F14)


def node(draw, box, title, desc, fill, status=None):
    shadow_rect(draw, box, fill, radius=10, width=3, shadow=4)
    x1, y1, x2, y2 = box
    draw.text((x1 + 12, y1 + 10), title, fill=INK, font=F16)
    wrap_text(draw, desc, x1 + 12, y1 + 38, x2 - x1 - 24, F12, fill=MUTED, max_lines=3)
    if status:
        badge(draw, (x2 - 82, y1 + 10), status, MINT if status == "done" else BLUE if status == "running" else YELLOW, F10, pad_x=8, h=22)


def option_a():
    img = Image.new("RGBA", (W, H), PAPER)
    draw = ImageDraw.Draw(img)
    dotted_bg(draw)
    topbar(draw, "AI 原生交付工作台", "方案 A：节点画布优先，像自动化平台一样看 CEO 派发四个 Worker")
    nav(draw, 18, 18, 988, "CEO")
    shadow_rect(draw, (132, 110, 1054, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    shadow_rect(draw, (1072, 110, 1418, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    label(draw, (156, 132), "CEO Agent Canvas", F28)
    draw.text((156, 172), "中心画布展示 CEO -> Design / Code / QA / Craft 的动态派发，不再让列表模式挤满首屏。", fill=MUTED, font=F14)

    # connector lines
    for end in [(292, 710), (520, 730), (738, 730), (920, 710)]:
        draw.line((594, 285, end[0], end[1]), fill=MINT, width=6)
        for i in range(0, 100, 18):
            x = 594 + (end[0] - 594) * i / 100
            y = 285 + (end[1] - 285) * i / 100
            draw.ellipse((x - 8, y - 8, x + 8, y + 8), fill=YELLOW if end[0] < 400 else MINT)

    paste_agent(img, "ceo", (594, 260), (130, 185))
    node(draw, (504, 346, 684, 424), "CEO Agent", "生成 Mission Plan", YELLOW, "ready")

    agents = [
        ("design", (252, 642), (170, 778, 386, 900), "Design Agent", "老板一屏清单、页面结构、状态设计", MINT_SOFT, "done"),
        ("code", (500, 672), (404, 792, 620, 914), "Code Agent", "连接器、脚本、PDF、应用文件", BLUE_SOFT, "running"),
        ("qa", (738, 672), (638, 792, 854, 914), "QA Agent", "误报漏报、回归和交付验收", BLUE_SOFT, "waiting"),
        ("cs", (930, 642), (872, 778, 1038, 900), "Craft Agent", "邮件发送、定时扫描、反馈回流", PINK_SOFT, "waiting"),
    ]
    for name, center, box, title, desc, fill, st in agents:
        paste_agent(img, name, center, (100, 150))
        node(draw, box, title, desc, fill, st)

    shadow_rect(draw, (720, 232, 1012, 390), MINT_SOFT, radius=10, width=3, shadow=4)
    label(draw, (740, 252), "交付物", F22)
    line(draw, (744, 304, 972, 340), PINK, width=2, radius=8)
    draw.text((806, 312), "打开 PDF", fill=WHITE, font=F16)
    line(draw, (744, 350, 972, 386), WHITE, width=2, radius=8)
    draw.text((790, 358), "查看监控报告", fill=INK, font=F16)

    # right inspector
    label(draw, (1096, 132), "Inspector", F24)
    node(draw, (1096, 180, 1392, 296), "CEO 理解", "每天早上 8 点监控抖音商户异常，最多 5 条，输出一屏清单。", MINT_SOFT)
    node(draw, (1096, 314, 1392, 430), "Worker Queue", "Code running 02:14；QA waiting；Craft waiting。", BLUE_SOFT)
    node(draw, (1096, 448, 1392, 548), "Mission History", "默认收起，只显示当前会话，展开后内部滚动。", WHITE)
    line(draw, (1096, 770, 1392, 908), WHITE, width=3, radius=10)
    draw.text((1116, 790), "Founder Command", fill=INK, font=F18)
    wrap_text(draw, "继续输入：把刚刚生成的报告发给老板邮箱，并附上默认水印。", 1116, 826, 250, F14, fill=MUTED, max_lines=3)
    line(draw, (1096, 926, 1236, 974), PINK, width=2, radius=8)
    draw.text((1124, 940), "派发跟进", fill=WHITE, font=F16)
    line(draw, (1250, 926, 1392, 974), MINT, width=2, radius=8)
    draw.text((1292, 940), "新对话", fill=INK, font=F16)
    img.convert("RGB").save(OUT / "option-a-canvas-ops.png", quality=95)


def option_b():
    img = Image.new("RGBA", (W, H), PAPER)
    draw = ImageDraw.Draw(img)
    dotted_bg(draw)
    topbar(draw, "AI 原生交付工作台", "方案 B：左右分栏 Mission Desk，计划、执行、交付同时可见")
    nav(draw, 18, 18, 988, "CEO")
    shadow_rect(draw, (132, 110, 760, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    shadow_rect(draw, (778, 110, 1418, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    label(draw, (158, 132), "CEO Mission Plan", F28)
    draw.text((158, 172), "把 CEO 理解、回复、原始需求压缩成摘要，点击展开详情；下方直接看 Worker 任务。", fill=MUTED, font=F14)
    shadow_rect(draw, (158, 210, 734, 366), MINT_SOFT, radius=10, width=3, shadow=4)
    badge(draw, (180, 232), "ready", MINT)
    badge(draw, (258, 232), "recurring_business_watch", YELLOW)
    draw.text((180, 278), "CEO 回复", fill=INK, font=F18)
    wrap_text(draw, "我理解这是一个长期监控任务：每天 08:00 扫描抖音商户数据，重点看退款率、新增差评、未跟进线索和成交下降。", 180, 312, 520, F14, fill=INK, max_lines=3)

    y = 398
    tasks = [
        ("CEO", "理解目标、复用上下文、确认缺失配置", YELLOW, "ready"),
        ("Design", "设计老板每天看到的一屏清单", MINT_SOFT, "done"),
        ("Code", "实现抖音/CSV 连接器和归一化脚本", BLUE_SOFT, "running"),
        ("QA", "回放历史数据，验证误报漏报", BLUE_SOFT, "waiting"),
        ("Craft", "定时扫描、发送报告、反馈回流", PINK_SOFT, "waiting"),
    ]
    for title, desc, fill, st in tasks:
        node(draw, (158, y, 734, y + 86), title, desc, fill, st)
        y += 104

    label(draw, (804, 132), "Delivery & QA", F28)
    draw.text((804, 172), "右侧只放老板最终要查收的东西：交付物、验收状态、阻塞配置。", fill=MUTED, font=F14)
    shadow_rect(draw, (804, 210, 1390, 388), YELLOW, radius=10, width=3, shadow=4)
    badge(draw, (824, 232), "Owner Visible Result", MINT)
    draw.text((824, 282), "每日 08:00 一屏风险清单", fill=INK, font=F28)
    wrap_text(draw, "最多 5 条异常，支持导出 CSV、截图发送、邮件推送。缺抖音授权时不假装运行。", 824, 324, 520, F14, fill=MUTED, max_lines=2)

    cards = [
        ("交付产物", "打开 PDF / 启动应用 / 查看监控报告都固定放在这里，不再滚动丢失。", MINT_SOFT),
        ("验收状态", "QA 通过、缺配置、发送失败、需要重规划全部集中展示。", BLUE_SOFT),
        ("知识沉淀", "人工处理、客户反馈、可复用答案作为关联资产，不挤在主流程里。", WHITE),
        ("运行日志", "Worker runs 10 条分页，内部滚动，不带动整个页面。", PINK_SOFT),
    ]
    y = 420
    for i, (title, desc, fill) in enumerate(cards):
        x = 804 if i % 2 == 0 else 1104
        yy = y + (i // 2) * 188
        shadow_rect(draw, (x, yy, x + 286, yy + 150), fill, radius=10, width=3, shadow=4)
        draw.text((x + 18, yy + 18), title, fill=INK, font=F22)
        wrap_text(draw, desc, x + 18, yy + 58, 238, F14, fill=MUTED, max_lines=3)

    line(draw, (804, 828, 1390, 940), WHITE, width=3, radius=10)
    draw.text((824, 850), "Founder Command", fill=INK, font=F18)
    wrap_text(draw, "继续输入：给刚刚的邮箱再发一份你好 PDF，CEO 会复用上次收件人，不会误判成新应用。", 824, 884, 500, F14, fill=MUTED, max_lines=2)
    img.convert("RGB").save(OUT / "option-b-split-mission-desk.png", quality=95)


def option_c():
    img = Image.new("RGBA", (W, H), PAPER)
    draw = ImageDraw.Draw(img)
    dotted_bg(draw)
    topbar(draw, "老板一屏监控台", "方案 C：老板结果优先，Agent 流程退到侧边，适合交付给客户")
    nav(draw, 18, 18, 988, "Ship")
    shadow_rect(draw, (132, 110, 1050, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    shadow_rect(draw, (1068, 110, 1418, 1006), "#fffdf3", radius=12, width=3, shadow=5)
    label(draw, (158, 132), "抖音商户异常清单", F28)
    draw.text((158, 172), "老板不看工作流细节，默认看到今天最重要的 5 条业务信号。", fill=MUTED, font=F14)

    metrics = [
        ("高风险", "5", MINT_SOFT),
        ("退款率", "↑18%", PINK_SOFT),
        ("未跟进线索", "12", BLUE_SOFT),
        ("新增差评", "4", YELLOW),
    ]
    for i, (title, value, fill) in enumerate(metrics):
        x = 158 + i * 214
        shadow_rect(draw, (x, 216, x + 190, 330), fill, radius=10, width=3, shadow=4)
        draw.text((x + 16, 236), title, fill=MUTED, font=F14)
        draw.text((x + 16, 270), value, fill=INK, font=F38)

    shadow_rect(draw, (158, 370, 1024, 792), WHITE, radius=12, width=3, shadow=4)
    label(draw, (182, 392), "今日最多 5 条关键异常", F24)
    risks = [
        ("high", "退款率异常上升", "近 24 小时退款率高于 7 日均值 18%，集中在 3 个商品。", "08:00"),
        ("high", "新增差评集中", "新增 4 条低分评价，关键词为发货慢、客服未回复。", "08:00"),
        ("warn", "线索 24 小时未跟进", "12 条高意向线索没有客服跟进记录。", "08:00"),
        ("warn", "成交连续下降", "连续 3 天成交额低于基准线，需要排查投放和客服。", "08:00"),
        ("info", "库存风险", "2 个热销 SKU 低于安全库存线。", "08:00"),
    ]
    y = 448
    for sev, title, desc, time in risks:
        fill = PINK_SOFT if sev == "high" else YELLOW if sev == "warn" else MINT_SOFT
        line(draw, (182, y, 998, y + 56), fill, width=2, radius=8)
        badge(draw, (198, y + 14), sev, PINK if sev == "high" else YELLOW if sev == "warn" else MINT, F10, h=24)
        draw.text((278, y + 10), title, fill=INK, font=F18)
        draw.text((278, y + 34), desc, fill=MUTED, font=F12)
        draw.text((938, y + 20), time, fill=MUTED, font=F12)
        y += 66

    line(draw, (158, 828, 1024, 940), WHITE, width=3, radius=10)
    draw.text((180, 850), "Founder Command", fill=INK, font=F18)
    wrap_text(draw, "继续输入：把这份报告发到公司群里，并提醒负责人今天 18:00 前处理高风险项。", 180, 884, 650, F16, fill=MUTED, max_lines=2)
    line(draw, (842, 866, 1000, 916), PINK, width=2, radius=8)
    draw.text((884, 880), "执行", fill=WHITE, font=F18)

    label(draw, (1092, 132), "Agent Sidecar", F24)
    node(draw, (1092, 184, 1390, 300), "CEO Agent", "已设置长期监控任务；缺配置时先拦截，不假装运行。", YELLOW, "ready")
    node(draw, (1092, 326, 1390, 438), "Craft Agent", "每日扫描、生成报告、邮件或群机器人推送。", PINK_SOFT, "running")
    node(draw, (1092, 464, 1390, 576), "QA Agent", "验证误报、漏报、重复提醒、发送失败。", BLUE_SOFT, "done")
    shadow_rect(draw, (1092, 626, 1390, 856), MINT_SOFT, radius=10, width=3, shadow=4)
    draw.text((1114, 650), "交付入口", fill=INK, font=F22)
    line(draw, (1114, 704, 1368, 746), PINK, width=2, radius=8)
    draw.text((1186, 714), "查看监控报告", fill=WHITE, font=F16)
    line(draw, (1114, 764, 1368, 806), WHITE, width=2, radius=8)
    draw.text((1202, 774), "导出 CSV", fill=INK, font=F16)
    img.convert("RGB").save(OUT / "option-c-boss-console.png", quality=95)


if __name__ == "__main__":
    option_a()
    option_b()
    option_c()
    print(OUT)
