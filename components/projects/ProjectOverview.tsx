import Link from "next/link";
import { updateProjectDetailsWithFeedback } from "@/app/(protected)/(admin)/projects/actions";
import { PortalActionForm } from "@/components/portal/PortalActionForm";
import { displayProgress } from "@/lib/project-display";
import { stageLabel } from "@/lib/delivery";
import { ProjectJourney } from "./ProjectJourney";

type Props = {
  project: {
    id: string;
    name: string;
    status: string;
    progress: number;
    due_date: string | null;
    internal_notes: string | null;
  };
  clientName: string | null;
};

export function ProjectOverview({ project, clientName }: Props) {
  const progress = displayProgress(project.progress);
  return (
    <div className="workspace-head">
      <div className="lead-detail-backline" style={{ marginBottom: 10 }}>
        <Link href="/projects" className="text-button">← Project Pipeline</Link>
      </div>
      <div className="workspace-title-row">
        <div>
          <p className="eyebrow electric">{clientName ?? "No client"} · Project workspace</p>
          <h2 style={{ margin: "6px 0 8px" }}>{project.name}</h2>
          <span className="stage-badge">{stageLabel(project.status)}</span>
        </div>
        <div className="studio-project-progress">
          <div
            className="progress-track"
            role="progressbar"
            aria-label="Project progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <p className="delivery-row-sub" style={{ marginTop: 6, textAlign: "right" }}>
            {progress}% ·{" "}
            {project.due_date
              ? `Due ${new Date(project.due_date + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric" })}`
              : "No due date"}
          </p>
        </div>
      </div>

      <ProjectJourney status={project.status} />

      <details className="panel studio-project-settings" style={{ marginTop: 14 }}>
        <summary
          className="panel-heading"
          style={{ cursor: "pointer", listStyle: "none" }}
        >
          <h3>Project details</h3>
          <span className="pipeline-count">Edit</span>
        </summary>
        <PortalActionForm action={updateProjectDetailsWithFeedback} lockOnSuccess={false} pendingMessage="Saving project details…" className="project-details-form" style={{ padding: "14px 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          <input type="hidden" name="project_id" value={project.id} />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <label className="field" style={{ minWidth: 120 }}>
              <span>Progress %</span>
              <input type="number" name="progress" min={0} max={100} defaultValue={project.progress} />
            </label>
            <label className="field" style={{ minWidth: 160 }}>
              <span>Due date</span>
              <input type="date" name="due_date" defaultValue={project.due_date ?? ""} />
            </label>
          </div>
          <label className="field">
            <span>Internal notes (never client-visible)</span>
            <textarea name="internal_notes" className="notes-area" defaultValue={project.internal_notes ?? ""} />
          </label>
          <div>
            <button type="submit" className="mini-button go">Save details</button>
          </div>
        </PortalActionForm>
      </details>
    </div>
  );
}
