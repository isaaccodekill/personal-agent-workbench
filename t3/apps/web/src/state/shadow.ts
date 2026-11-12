import { WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { connectionAtomRuntime } from "../connection/runtime";
export const shadowEnvironment = {
  events: createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "shadow:events",
    tag: WS_METHODS.shadowSubscribe,
  }),
  configure: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "shadow:configure",
    tag: WS_METHODS.shadowConfigure,
  }),
  review: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "shadow:review",
    tag: WS_METHODS.shadowReview,
  }),
  cancel: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "shadow:cancel",
    tag: WS_METHODS.shadowCancel,
  }),
  dismiss: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "shadow:dismiss",
    tag: WS_METHODS.shadowDismiss,
  }),
};
