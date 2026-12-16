package cn.edu.campusrunning.plan.repository;
import cn.edu.campusrunning.plan.model.Plan;

public interface PlanRepository {
    Plan load(); // null 表示尚未保存
    void save(Plan plan); // 失败抛出异常并保留旧值
}
