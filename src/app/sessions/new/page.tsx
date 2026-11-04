import { requireUser } from "@/lib/auth";
import NewSessionForm from "./form";

export default async function NewSession() {
  await requireUser();
  return <NewSessionForm />;
}
