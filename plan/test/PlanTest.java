package cn.edu.campusrunning.plan;

import cn.edu.campusrunning.plan.model.Plan;
import cn.edu.campusrunning.plan.model.Plan.*;
import cn.edu.campusrunning.plan.provider.*;
import cn.edu.campusrunning.plan.repository.PlanRepository;
import cn.edu.campusrunning.plan.service.Planner;
import java.time.*;
import java.util.*;

/** 只使用模拟成绩和内存仓库，手动运行。 */
public class PlanTest {
    static final LocalDate MON=LocalDate.of(2026,12,14);
    static final Clock CLOCK=Clock.fixed(MON.atStartOfDay().toInstant(ZoneOffset.UTC),ZoneOffset.UTC);
    static final SchoolHours HOURS=d->Arrays.asList(new Slot(d,LocalTime.of(7,0),LocalTime.of(9,0)),
            new Slot(d,LocalTime.of(17,0),LocalTime.of(19,0))); // 仅测试
    static final List<LocalDate> dates=new ArrayList<>();
    static Progress current;
    static String memory;
    static int passed;
    static final PlanRepository store=new PlanRepository() {
        public Plan load(){ return memory==null?null:Plan.decode(memory); }
        public void save(Plan plan){ memory=plan.encode(); }
    };
    static Planner planner(PlanModel model){
        return new Planner(()->current,HOURS,store,model,CLOCK,DayOfWeek.MONDAY);
    }
    static Slot slot(int day){ return new Slot(MON.plusDays(day),LocalTime.of(16,0),LocalTime.of(20,0)); }
    static void ok(boolean condition,String label){
        if (!condition) throw new AssertionError(label);
        System.out.println("PASS "+label);
        passed++;
    }
    static void rejects(Runnable action,String message){
        try { action.run(); } catch(IllegalArgumentException e){
            ok(e.getMessage().contains(message),message);
            return;
        }
        throw new AssertionError(message);
    }
    public static void main(String[] args) {
        for(int i=1;i<=28;i++) dates.add(MON.minusDays(i*3));
        current=new Progress(2026,false,dates);
        ok(new Progress(2024,false,dates).left()==12 && new Progress(2025,false,dates).target==40,"grade");
        Planner p=planner(null);
        LocalDate end=MON.plusDays(12);
        List<Slot> free=Arrays.asList(slot(0),slot(1),slot(2),slot(3),slot(7));
        rejects(()->new Slot(MON,LocalTime.NOON,LocalTime.MIN),"结束时间");
        rejects(()->p.preview(Arrays.asList(slot(0),slot(0)),end,false),"重复");
        rejects(()->p.preview(free,MON,false),"超过截止");
        rejects(()->p.preview(free.subList(0,1),end,false),"不足");
        Planner.Draft first=p.preview(free,end,false);
        ok(first.after.tasks.size()==2 && first.after.tasks.get(0).start.getHour()==17 && first.after.tasks.get(1).date.equals(MON.plusDays(7)),"spread and windows");
        ok(memory==null,"preview only");
        p.cancel();
        rejects(()->p.confirm(first),"失效");
        p.confirm(p.preview(free,end,false));
        ok(planner(null).saved().tasks.equals(first.after.tasks),"reload");
        String original=memory;
        ok(planner((s,n)->Arrays.asList(s.get(0),s.get(0))).preview(free,end,false).fallback,"daily limit");
        ok(planner((s,n)->{throw new Exception();}).preview(free,end,false).fallback && memory.equals(original),"model failure");
        current=new Progress(2026,false,dates.subList(0,26));
        rejects(()->p.preview(free.subList(0,4),end,false),"最多可安排 3");
        ok(planner((s,n)->s.subList(0,4)).preview(free,end,false).fallback,"weekly limit");
        current=new Progress(2026,true,dates);
        rejects(()->p.preview(free,end,false),"免跑");
        dates.add(MON);
        current=new Progress(2026,false,dates);
        store.save(new Plan(end,Arrays.asList(slot(-3),slot(-1),slot(4))));
        original=memory;
        Planner.Draft adjusted=p.preview(free,end,true);
        ok(adjusted.after.tasks.contains(slot(-3)) && adjusted.removed().contains(slot(-1)) && adjusted.after.tasks.size()==2,"adjust");
        p.cancel();
        ok(original.equals(memory),"cancel preserves plan");
        Planner.Draft stale=p.preview(free,end,true);
        dates.add(MON.minusDays(1));
        current=new Progress(2026,false,dates);
        rejects(()->p.confirm(stale),"成绩已变化");
        rejects(()->p.preview(free,end,false),"目标已完成");
        ok(original.equals(memory),"failure preserves plan");
        current=new Progress(2026,false,dates.subList(0,28));
        Planner missing=new Planner(()->current,null,store,null,CLOCK,DayOfWeek.MONDAY);
        rejects(()->missing.preview(free,end,false),"尚未配置");
        List<LocalDate> weekDates=new ArrayList<>(dates.subList(0,26));
        weekDates.add(MON);
        current=new Progress(2026,false,weekDates);
        rejects(()->p.preview(free.subList(0,4),end,false),"最多可安排 2");
        System.out.println(passed+" passed");
    }
}
