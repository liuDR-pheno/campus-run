package cn.edu.campusrunning.plan.provider;
import cn.edu.campusrunning.plan.model.Plan.Slot;
import java.util.List;

public interface PlanModel {
    List<Slot> select(List<Slot> candidates, int count) throws Exception;
}
