package cn.edu.campusrunning.plan.service;
import cn.edu.campusrunning.plan.model.Plan;
import cn.edu.campusrunning.plan.model.Plan.*;
import cn.edu.campusrunning.plan.provider.*;
import cn.edu.campusrunning.plan.repository.PlanRepository;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

public final class Planner {
    private final ProgressProvider scores;
    private final SchoolHours hours;
    private final PlanRepository store;
    private final PlanModel model;
    private final Clock clock;
    private final DayOfWeek firstDay;
    private Draft pending;

    public Planner(ProgressProvider scores, SchoolHours hours, PlanRepository store,
                   PlanModel model, Clock clock, DayOfWeek firstDay) {
        this.scores=scores;
        this.hours=hours;
        this.store=store;
        this.model=model;
        this.clock=clock;
        this.firstDay=Objects.requireNonNull(firstDay);
    }

    public static final class Draft {
        public final Plan before, after;
        public final boolean fallback;
        private final Progress snapshot;
        private final List<Slot> free;
        private Draft(Plan before, Plan after, boolean fallback, Progress p, List<Slot> free) {
            this.before=before;
            this.after=after;
            this.fallback=fallback;
            this.snapshot=p;
            this.free=new ArrayList<>(free);
        }
        public List<Slot> removed() { return difference(before,after); }
        public List<Slot> added() { return difference(after,before); }
        private static List<Slot> difference(Plan a, Plan b) {
            List<Slot> result = new ArrayList<>();
            if (a!=null) result.addAll(a.tasks);
            if (b!=null) result.removeAll(b.tasks);
            return result;
        }
    }

    public LocalDate today() { return LocalDate.now(clock); }
    public Plan saved() { return store.load(); }
    public Progress progress() {
        Progress p=scores.read();
        for (LocalDate d:p.valid) check(!d.isAfter(today()),"成绩包含未来日期");
        return p;
    }
    public boolean missed(Slot s, Progress p) {
        return !p.valid.contains(s.date) && !s.date.atTime(s.end).isAfter(LocalDateTime.now(clock));
    }
    private static void check(boolean condition,String message) {
        if (!condition) throw new IllegalArgumentException(message);
    }
    private LocalDate week(LocalDate day) {
        return day.with(TemporalAdjusters.previousOrSame(firstDay));
    }
    private Map<LocalDate,Integer> used(Progress p) {
        Map<LocalDate,Integer> counts=new HashMap<>();
        for (LocalDate d:p.valid) counts.merge(week(d),1,Integer::sum);
        return counts;
    }

    private List<Slot> candidates(List<Slot> free,LocalDate deadline,Progress p) {
        check(hours!=null,"尚未配置学校有效时段");
        check(deadline!=null && !deadline.isBefore(today()),"请选择今天或之后的截止日期");
        check(free!=null && !free.isEmpty(),"请先添加空闲日期");
        LocalDateTime now=LocalDateTime.now(clock);
        Set<LocalDate> seen=new HashSet<>();
        List<Slot> result=new ArrayList<>();
        for (Slot f:free) {
            check(f!=null && seen.add(f.date),"空闲日期重复或缺失");
            check(!f.date.isAfter(deadline),"空闲日期超过截止日");
            if (p.valid.contains(f.date)) continue;
            check(f.date.atTime(f.end).isAfter(now),"请移除已过期的空闲时间");
            Slot best=null;
            List<Slot> windows=hours.windows(f.date);
            check(windows!=null,"学校时段配置缺失");
            for (Slot w:windows) {
                check(f.date.equals(w.date),"学校时段日期不匹配");
                LocalTime a=f.start.isAfter(w.start)?f.start:w.start;
                LocalTime b=f.end.isBefore(w.end)?f.end:w.end;
                if (f.date.equals(now.toLocalDate()) && a.isBefore(now.toLocalTime())) {
                    LocalDateTime next=now.withSecond(0).withNano(0).plusMinutes(1);
                    if (!next.toLocalDate().equals(f.date)) continue;
                    a=next.toLocalTime();
                }
                if (a.isBefore(b) && (best==null || Duration.between(a,b).compareTo(Duration.between(best.start,best.end))>0))
                    best=new Slot(f.date,a,b);
            }
            if (best!=null) result.add(best);
        }
        result.sort(Comparator.comparing(s->s.date));
        return result;
    }

    // 先按周压缩到剩余容量，再从可行序列中等距选取。
    private static List<Slot> spread(List<Slot> slots,int n) {
        List<Slot> result=new ArrayList<>();
        for (int i=0;i<n;i++) result.add(slots.get((int)((2L*i+1)*slots.size()/(2L*n))));
        return result;
    }
    private List<Slot> local(List<Slot> slots,Progress p) {
        Map<LocalDate,List<Slot>> groups=new LinkedHashMap<>();
        Map<LocalDate,Integer> counts=used(p);
        for (Slot s:slots) groups.computeIfAbsent(week(s.date),k->new ArrayList<>()).add(s);
        List<Slot> pool=new ArrayList<>();
        groups.forEach((w,g)->pool.addAll(spread(g,Math.min(g.size(),3-counts.getOrDefault(w,0)))));
        check(pool.size()>=p.left(),"剩余时间不足，需 "+p.left()+" 次，最多可安排 "+pool.size()+" 次");
        return spread(pool,p.left());
    }
    private void validate(List<Slot> chosen,List<Slot> options,Progress p) {
        check(chosen.size()==p.left(),"任务数量不符");
        Set<LocalDate> days=new HashSet<>(p.valid);
        Map<LocalDate,Integer> counts=used(p);
        for (Slot s:chosen) {
            check(options.contains(s),"计划时段已失效，请重新生成");
            check(days.add(s.date),"同一天最多一次");
            check(counts.merge(week(s.date),1,Integer::sum)<=3,"每周最多三次");
        }
    }
    public synchronized Draft preview(List<Slot> free,LocalDate deadline,boolean adjust) {
        pending=null;
        Progress p=progress();
        check(!p.exempt,"已免跑，无需计划");
        check(p.left()>0,"目标已完成");
        Plan old=saved();
        if (adjust) check(old!=null && old.tasks.stream().anyMatch(s->missed(s,p)),"没有待调整的缺跑任务");
        List<Slot> options=candidates(free,deadline,p);
        List<Slot> chosen=local(options,p);
        boolean fallback=false;
        if (model!=null) {
            try {
                List<Slot> proposed=new ArrayList<>(model.select(Collections.unmodifiableList(options),p.left()));
                validate(proposed,options,p);
                chosen=proposed;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("生成已中断",e);
            } catch (Exception e) { fallback=true; }
        }
        validate(chosen,options,p);
        if (old!=null) for (Slot s:old.tasks) if (p.valid.contains(s.date)) chosen.add(s);
        return pending=new Draft(old,new Plan(deadline,chosen),fallback,p,free);
    }
    public synchronized void cancel() { pending=null; }
    public synchronized void confirm(Draft d) {
        check(d!=null && d==pending,"预览已失效");
        pending=null;
        Progress p=progress();
        check(!p.exempt && p.target==d.snapshot.target && p.valid.equals(d.snapshot.valid),"成绩已变化，请重新生成");
        Plan current=saved();
        check(Objects.equals(current==null?null:current.encode(),d.before==null?null:d.before.encode()),"原计划已变化");
        List<Slot> future=new ArrayList<>();
        for (Slot s:d.after.tasks) if (!p.valid.contains(s.date)) future.add(s);
        validate(future,candidates(d.free,d.after.deadline,p),p);
        store.save(d.after);
    }
}
