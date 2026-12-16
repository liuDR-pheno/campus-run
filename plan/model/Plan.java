package cn.edu.campusrunning.plan.model;
import java.time.*;
import java.util.*;

public final class Plan {
    public static final class Slot {
        public final LocalDate date;
        public final LocalTime start, end;
        public Slot(LocalDate date, LocalTime start, LocalTime end) {
            this.date = Objects.requireNonNull(date);
            this.start = Objects.requireNonNull(start);
            this.end = Objects.requireNonNull(end);
            if (!start.isBefore(end)) throw new IllegalArgumentException("结束时间须晚于开始时间");
        }
        public String toString() { return date+" "+start+"–"+end; }
        public boolean equals(Object o) {
            if (!(o instanceof Slot)) return false;
            Slot s = (Slot)o;
            return date.equals(s.date) && start.equals(s.start) && end.equals(s.end);
        }
        public int hashCode() { return Objects.hash(date,start,end); }
    }

    public static final class Progress {
        public final int target;
        public final boolean exempt;
        public final Set<LocalDate> valid;
        public Progress(int grade, boolean exempt, Collection<LocalDate> dates) {
            if (grade < 2024 || grade > 2026) throw new IllegalArgumentException("年级目标未配置");
            target = grade == 2026 ? 30 : 40;
            this.exempt = exempt;
            valid = Collections.unmodifiableSet(new HashSet<>(dates));
            if (valid.contains(null)) throw new IllegalArgumentException("有效成绩日期缺失");
        }
        public int left() { return exempt ? 0 : Math.max(0,target-valid.size()); }
    }

    public final LocalDate deadline;
    public final List<Slot> tasks;
    public Plan(LocalDate deadline, Collection<Slot> tasks) {
        this.deadline = Objects.requireNonNull(deadline);
        List<Slot> copy = new ArrayList<>(tasks);
        copy.sort(Comparator.comparing(s -> s.date));
        this.tasks = Collections.unmodifiableList(copy);
    }
    public String encode() {
        StringBuilder b = new StringBuilder(deadline.toString());
        for (Slot s : tasks) b.append("\n").append(s.date).append(",").append(s.start).append(",").append(s.end);
        return b.toString();
    }
    public static Plan decode(String raw) {
        String[] rows = raw.split("\n",-1);
        List<Slot> tasks = new ArrayList<>();
        for (int i=1;i<rows.length;i++) {
            String[] f = rows[i].split(",",-1);
            if (f.length!=3) throw new IllegalArgumentException("计划记录损坏");
            tasks.add(new Slot(LocalDate.parse(f[0]),LocalTime.parse(f[1]),LocalTime.parse(f[2])));
        }
        return new Plan(LocalDate.parse(rows[0]),tasks);
    }
}
