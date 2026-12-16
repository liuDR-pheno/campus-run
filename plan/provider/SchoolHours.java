package cn.edu.campusrunning.plan.provider;
import cn.edu.campusrunning.plan.model.Plan.Slot;
import java.time.LocalDate;
import java.util.List;

public interface SchoolHours {
    // 返回当天所有有效区间。空列表表示当天禁止安排。
    List<Slot> windows(LocalDate day);
}
