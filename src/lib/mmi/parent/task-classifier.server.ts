import { capabilityForTask, type MmiCapability } from "../capabilities";
import { classifyMmiTask, type MmiRouterTask } from "../router.server";

export type ParentTaskClassification = {
  task: MmiRouterTask;
  capability: MmiCapability;
};

export function classifyParentTask(message: string): ParentTaskClassification {
  const task = classifyMmiTask(message);
  return { task, capability: capabilityForTask(task) };
}
