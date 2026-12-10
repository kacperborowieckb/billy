import { isMissingInstance } from "../src/background-job/job-workflows.ts";
import type { JobWorkflowBinding } from "../src/background-job/job-workflows.ts";

const instanceExists = async (binding: JobWorkflowBinding, jobId: string) => {
  try {
    const instance = await binding.get(jobId);
    await instance.status();
    return true;
  } catch (error) {
    if (isMissingInstance(error)) {
      return false;
    }
    throw error;
  }
};

export const jobInstancesLeft = async (
  binding: JobWorkflowBinding,
  jobIds: readonly string[]
) => {
  const exists = await Promise.all(
    jobIds.map((jobId) => instanceExists(binding, jobId))
  );
  return exists.filter(Boolean).length;
};
