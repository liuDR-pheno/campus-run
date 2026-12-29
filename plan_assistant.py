"""Interpret common Chinese schedule messages and rank verified running slots."""
import re
from datetime import date, datetime, time, timedelta

WEEKDAYS = "一二三四五六日"
PARTS = {"清晨": (330, 480), "早上": (360, 540), "上午": (480, 720),
         "中午": (690, 810), "下午": (780, 1080), "傍晚": (990, 1170),
         "晚上": (1080, 1350), "全天": (0, 1440)}
DAY = (r"\d{4}-\d{2}-\d{2}|\d{1,2}月\d{1,2}[日号]?|大后天|后天|明天|今天|今晚|"
       r"(?:(?:下周|本周|这周)|(?:每个|每|下个|这个)?(?:星期|礼拜|周))[一二三四五六日天末]")
CHANGE = re.compile(r"换|改期|改到|改成|改一下|挪|调整")
BUSY = re.compile(r"没空|没跑|缺跑|不行|不能跑|不方便|有课|上课|开会|会议|考试|有事|要忙|有安排|占用")
FREE = re.compile(r"有空|空闲|没课|可以|能跑|都行|方便")
COUNT = re.compile(r"(?:想跑|跑|安排|每周)\s*([1-7一二两三四五六七])\s*次")
CLAUSE = re.compile(r"[，,。；;！!？?、\n]+")
RANGE = re.compile(r"(\d{1,2})(?:[:：](\d{2})|点(半)?)?\s*(?:[-–—~～至到])\s*"
                   r"(\d{1,2})(?:[:：](\d{2})|点(半)?)?")


def days_for(label, clock):
    today = clock.date()
    monday = today - timedelta(days=today.weekday())
    label = label.replace("星期", "周").replace("礼拜", "周")
    if "周" in label and label.endswith("天"):
        label = label[:-1] + "日"
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", label):
        try:
            return [date.fromisoformat(label)]
        except ValueError:
            return []
    month_day = re.fullmatch(r"(\d{1,2})月(\d{1,2})[日号]?", label)
    if month_day:
        try:
            day = date(today.year, *map(int, month_day.groups()))
            return [day if day >= today else day.replace(year=today.year + 1)]
        except ValueError:
            return []
    relative = {"今天": 0, "今晚": 0, "明天": 1, "后天": 2, "大后天": 3}
    if label in relative:
        return [today + timedelta(days=relative[label])]
    indexes = [5, 6] if label.endswith("末") else [WEEKDAYS.index(label[-1])]
    if label.startswith(("本", "这")):
        return [monday + timedelta(days=i) for i in indexes]
    if label.startswith("下"):
        return [monday + timedelta(days=7 + i) for i in indexes]
    if len(indexes) == 2:
        return [monday + timedelta(days=i) for i in indexes if monday + timedelta(days=i) >= today]
    return [today + timedelta(days=(indexes[0] - today.weekday()) % 7)]


def time_bounds(detail, part):
    values = list(RANGE.finditer(detail))
    if values:
        bounds = []
        for match in values:
            h, m, half, end, em, ehalf = match.groups()
            start_hour, end_hour = int(h), int(end)
            suffix = detail[match.end():]
            if part in ("下午", "中午", "傍晚", "晚上"):
                start_hour += 12 if start_hour < 12 else 0
                end_hour += 12 if end_hour < 12 else 0
            minutes = int(m or (30 if half else 0))
            end_minutes = int(em or (30 if ehalf else 0))
            start, stop = start_hour * 60 + minutes, end_hour * 60 + end_minutes
            if start_hour < 24 and end_hour <= 24 and minutes < 60 and end_minutes < 60 and start < stop <= 1440 and not suffix.startswith("节"):
                bounds.append((start, stop))
        return bounds
    single = re.search(r"(\d{1,2})(?:[:：](\d{2})|点(半)?)\s*(以后|之后|起|前)?", detail)
    if single:
        h, m, half, direction = single.groups()
        hour = int(h)
        if part in ("下午", "中午", "傍晚", "晚上") and hour < 12:
            hour += 12
        minute = int(m or (30 if half else 0))
        if hour >= 24 or minute >= 60:
            return []
        start = hour * 60 + minute
        if direction == "前":
            return [(PARTS.get(part, (0, 1440))[0], start)]
        if direction:
            return [(start, PARTS.get(part, (0, 1440))[1])]
        # A single clock time says when the appointment starts, without giving its duration.
        return [(start, max(start + 50, PARTS.get(part, (0, 1440))[1]))]
    return [PARTS.get(part, (0, 1440))]


def parse_message(text, clock):
    """Dates and approximate times stay structured instead of being reparsed as formatted text."""
    replacements = dict(zip("一二两三四五六七八九", (1, 2, 2, 3, 4, 5, 6, 7, 8, 9)))
    text = re.sub(r"([一二两三四五六七八九十]+)点",
                  lambda m: str(replacements.get(m[1], {"十": 10, "十一": 11, "十二": 12}.get(m[1], m[1]))) + "点", text)
    entries, unknown, moves = [], [], []
    target = COUNT.search(text)
    count = (replacements.get(target[1]) or int(target[1])) if target else None
    preference = None
    scope = re.search(r"下周|本周|这周", CLAUSE.split(text, 1)[0][:5]) if count else None
    week = 1 if scope and scope[0] == "下周" else 0
    for clause in filter(None, (s.strip() for s in CLAUSE.split(text))):
        mentions = list(re.finditer(DAY, clause))
        if not mentions:
            part = next((part for part in PARTS if part in clause), None)
            if part and (re.search(r"喜欢|尽量|最好|想|优先|改|就", clause) or len(clause) <= 3):
                preference = part
            elif BUSY.search(clause):
                unknown.append(clause)
            elif not (part or COUNT.search(clause) or CHANGE.search(clause) or re.search(r"帮我|跑步|别连|计划|安排|这周|本周|下周", clause)):
                unknown.append(clause)
            continue
        for i, mention in enumerate(mentions):
            label = mention[0]
            previous_end = mentions[i-1].end() if i else 0
            prefix = clause[previous_end:mention.start()]
            detail = clause[mention.end():mentions[i+1].start() if i+1 < len(mentions) else len(clause)]
            part = next((part for part in PARTS if part in detail), "晚上" if label == "今晚" else None)
            if part is None and re.match(r"饭后|吃完饭", detail):
                part = "晚上"
            dates = days_for(label, clock)
            bounds = time_bounds(detail, part)
            if not dates or not bounds:
                unknown.append(clause)
                continue
            if CHANGE.search(prefix):
                moves.extend((day.isoformat(), start, end) for day in dates for start, end in bounds)
                continue
            busy = BUSY.search(detail)
            explicit = not busy and bool(FREE.search(detail) or part or RANGE.search(detail))
            if not busy and not explicit and detail.strip(" 和跟及或") and not COUNT.search(detail) and not CHANGE.search(detail):
                unknown.append(clause)
                continue
            entries.extend((day.isoformat(), start, end, "busy" if busy else "free" if explicit else "suggest")
                           for day in dates for start, end in bounds if start < end)
    return {"entries": entries, "moves": moves, "count": count, "week": week,
            "preference": preference, "unknown": unknown, "change": bool(CHANGE.search(text)),
            "spacing": bool(re.search(r"别连|不连|隔一天|隔天|错开", text))}


def candidate_slots(day, clock, entries, forecast, is_valid, preference=None):
    busy = [(start, end) for _, start, end, kind in entries if kind == "busy"]
    free = [(start, end) for _, start, end, kind in entries if kind == "free"]
    suggested = [(start, end) for _, start, end, kind in entries if kind == "suggest"]
    preferred = PARTS.get(preference)
    for minute in range(330, 1350-49, 15):
        end = minute + 50
        stamp = datetime.combine(day, time(minute // 60, minute % 60), clock.tzinfo)
        if stamp <= clock or not is_valid(stamp, stamp + timedelta(minutes=50)):
            continue
        known = any(start <= minute and end <= stop for start, stop in free)
        if (free and not known) or any(minute < stop and end > start for start, stop in busy):
            continue
        if suggested and not any(start <= minute and end <= stop for start, stop in suggested) and not known:
            continue
        end_hour = stamp + timedelta(minutes=49)
        weather = [forecast.get(f"{value:%Y-%m-%dT%H}:00") for value in (stamp, end_hour)]
        risk = 1
        if all(weather):
            risk = 2 if any(h["rain"] >= 60 or h["code"] >= 51 for h in weather) else 0
        pref = int(bool(preferred and not (preferred[0] <= minute and end <= preferred[1])))
        score = (risk, pref, min(abs(minute-1050), abs(minute-420)+30), stamp)
        yield score, stamp, ("在你给的空档内，预留 50 分钟。" if known else
                             "已避开识别到的安排，预留 50 分钟，请确认这段有空。")
