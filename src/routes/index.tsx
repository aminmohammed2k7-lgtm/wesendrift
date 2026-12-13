import { createFileRoute } from "@tanstack/react-router";
import { WesenApp } from "../wesendrift/App";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <WesenApp />;
}
