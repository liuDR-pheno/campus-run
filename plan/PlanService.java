package cn.edu.campusrunning.plan;

import java.util.List;

/**
 * 智能计划接口草稿。只声明交互所需的数据，尚未接入 Android 或服务端。
 * 时间字符串沿用服务端的 ISO 8601 格式。
 */
public interface PlanService {
    // 查询已确认的计划
    Plan current();

    // 首次生成和缺跑调整都先预览，提交可用的开始时间
    Preview draft(List<String> slots);

    // 用户明确确认后才允许替换原计划
    Plan confirm(String draftId);

    void cancel(String draftId);

    interface Plan {
        int version();
        List<String> items();
    }

    interface Preview {
        // 对应服务端的 draft 或 unreachable
        String status();
        String reason();     // 无法安排时的原因
        Draft proposal();    // 无法安排时为空
    }

    interface Draft {
        String id();
        int version();
        int remaining();
        List<String> previous();
        List<String> items();
        String note();
    }
}
