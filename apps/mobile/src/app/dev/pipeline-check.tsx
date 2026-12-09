import { Redirect } from "expo-router";

import { PipelineCheckScreen } from "@/imaging/ui/pipeline-check-screen";

export default function PipelineCheckRoute() {
  if (!__DEV__) return <Redirect href="/" />;

  return <PipelineCheckScreen />;
}
