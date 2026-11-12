import { WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { connectionAtomRuntime } from "../connection/runtime";

export const canvasEnvironment = {
  events: createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "canvas:events",
    tag: WS_METHODS.canvasSubscribe,
  }),
  read: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "canvas:read",
    tag: WS_METHODS.canvasRead,
  }),
  create: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "canvas:create",
    tag: WS_METHODS.canvasCreate,
  }),
  propose: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "canvas:propose",
    tag: WS_METHODS.canvasPropose,
  }),
  decide: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "canvas:decide",
    tag: WS_METHODS.canvasDecide,
  }),
  save: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "canvas:save",
    tag: WS_METHODS.canvasSave,
  }),
};
