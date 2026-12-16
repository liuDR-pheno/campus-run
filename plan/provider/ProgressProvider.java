package cn.edu.campusrunning.plan.provider;
import cn.edu.campusrunning.plan.model.Plan.Progress;

/** 当前学生、当前考核周期内所有有效跑步日期的只读快照。 */
public interface ProgressProvider {
    Progress read();
}
