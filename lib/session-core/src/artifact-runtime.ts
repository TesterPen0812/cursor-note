import type { AgentArtifactAction } from "./bridge";
import type { ArtifactRevision, FinalArtifact, SessionDetail } from "./types";
import { createId } from "./util";

const MAX_ARTIFACTS = 100;
const MAX_TITLE_LENGTH = 120;
const MAX_MARKDOWN_LENGTH = 1_000_000;

export class ArtifactConflictError extends Error {
  readonly code = "artifact_conflict";
  constructor(message: string) {
    super(message);
    this.name = "ArtifactConflictError";
  }
}

export class ArtifactValidationError extends Error {
  readonly code = "artifact_validation";
  constructor(message: string) {
    super(message);
    this.name = "ArtifactValidationError";
  }
}

export interface ArtifactRuntimeHooks {
  onArtifact?(artifact: FinalArtifact): void;
  onArtifactDeleted?(artifactId: string): void;
  onRevision?(revision: ArtifactRevision): void;
}

export interface ArtifactMutationResult {
  artifact: FinalArtifact;
  revision: ArtifactRevision;
}

function now(): string {
  return new Date().toISOString();
}

function cloneArtifact(artifact: FinalArtifact): FinalArtifact {
  return structuredClone(artifact);
}

function cleanTitle(title: string): string {
  const value = title.trim().replace(/\s+/g, " ");
  if (!value) throw new ArtifactValidationError("Artifact title cannot be empty");
  if (value.length > MAX_TITLE_LENGTH) {
    throw new ArtifactValidationError(`Artifact title cannot exceed ${MAX_TITLE_LENGTH} characters`);
  }
  return value;
}

function validateMarkdown(markdown: string): string {
  if (typeof markdown !== "string") throw new ArtifactValidationError("Artifact content must be text");
  if (markdown.length > MAX_MARKDOWN_LENGTH) {
    throw new ArtifactValidationError(`Artifact content cannot exceed ${MAX_MARKDOWN_LENGTH} characters`);
  }
  return markdown;
}

function versionOf(artifact: FinalArtifact): number {
  return artifact.version ?? 1;
}

function ensureUniqueTitle(detail: SessionDetail, title: string, exceptId?: string): void {
  if (detail.artifacts.some((item) => item.id !== exceptId && item.title.toLowerCase() === title.toLowerCase())) {
    throw new ArtifactValidationError(`An artifact named "${title}" already exists`);
  }
}

function requireArtifact(detail: SessionDetail, artifactId: string): FinalArtifact {
  const artifact = detail.artifacts.find((item) => item.id === artifactId);
  if (!artifact) throw new ArtifactValidationError(`Artifact ${artifactId} not found`);
  return artifact;
}

function assertVersion(artifact: FinalArtifact, expectedVersion?: number): void {
  if (expectedVersion != null && versionOf(artifact) !== expectedVersion) {
    throw new ArtifactConflictError(
      `${artifact.title} changed before this action could be applied (expected version ${expectedVersion}, found ${versionOf(artifact)})`,
    );
  }
}

function storeRevision(
  detail: SessionDetail,
  revision: ArtifactRevision,
  hooks: ArtifactRuntimeHooks,
): ArtifactRevision {
  detail.artifactRevisions.unshift(revision);
  hooks.onRevision?.(structuredClone(revision));
  return revision;
}

export function normalizeArtifactState(detail: SessionDetail): SessionDetail {
  detail.artifactRevisions ??= [];
  const stamp = detail.session.endedAt ?? detail.session.startedAt;
  for (const artifact of detail.artifacts) {
    artifact.version ??= 1;
    artifact.updatedAt ??= artifact.createdAt || stamp;
  }
  return detail;
}

export function createArtifact(
  detail: SessionDetail,
  input: { title: string; markdown?: string },
  source: ArtifactRevision["source"] = "user",
  hooks: ArtifactRuntimeHooks = {},
): ArtifactMutationResult {
  normalizeArtifactState(detail);
  if (detail.artifacts.length >= MAX_ARTIFACTS) {
    throw new ArtifactValidationError(`A session cannot contain more than ${MAX_ARTIFACTS} artifacts`);
  }
  const title = cleanTitle(input.title);
  const markdown = validateMarkdown(input.markdown ?? `# ${title}\n`);
  ensureUniqueTitle(detail, title);
  const createdAt = now();
  const artifact: FinalArtifact = {
    id: createId("art"),
    sessionId: detail.session.id,
    kind: "custom",
    title,
    markdown,
    createdAt,
    updatedAt: createdAt,
    version: 1,
    edited: source !== "system",
    modelInfo: { provider: source === "agent" ? "agent" : "local", model: "artifact-runtime-v1" },
  };
  detail.artifacts.push(artifact);
  const revision = storeRevision(detail, {
    id: createId("rev"),
    sessionId: detail.session.id,
    artifactId: artifact.id,
    createdAt,
    description: `Created ${title}`,
    operation: "create",
    source,
    title,
    previousMarkdown: "",
    markdown,
    versionBefore: 0,
    versionAfter: 1,
  }, hooks);
  hooks.onArtifact?.(cloneArtifact(artifact));
  return { artifact: cloneArtifact(artifact), revision: structuredClone(revision) };
}

export function updateArtifactContent(
  detail: SessionDetail,
  artifactId: string,
  markdown: string,
  options: { description?: string; expectedVersion?: number; source?: ArtifactRevision["source"] } = {},
  hooks: ArtifactRuntimeHooks = {},
): ArtifactMutationResult {
  normalizeArtifactState(detail);
  const artifact = requireArtifact(detail, artifactId);
  assertVersion(artifact, options.expectedVersion);
  const nextMarkdown = validateMarkdown(markdown);
  if (nextMarkdown === artifact.markdown) {
    throw new ArtifactValidationError(`${artifact.title} already contains that content`);
  }
  const before = cloneArtifact(artifact);
  const versionBefore = versionOf(artifact);
  artifact.markdown = nextMarkdown;
  artifact.version = versionBefore + 1;
  artifact.updatedAt = now();
  artifact.edited = true;
  const revision = storeRevision(detail, {
    id: createId("rev"),
    sessionId: detail.session.id,
    artifactId,
    createdAt: artifact.updatedAt,
    description: options.description?.trim() || `Updated ${artifact.title}`,
    operation: "update",
    source: options.source ?? "user",
    previousTitle: before.title,
    title: artifact.title,
    previousMarkdown: before.markdown,
    markdown: artifact.markdown,
    versionBefore,
    versionAfter: artifact.version,
  }, hooks);
  hooks.onArtifact?.(cloneArtifact(artifact));
  return { artifact: cloneArtifact(artifact), revision: structuredClone(revision) };
}

export function renameArtifact(
  detail: SessionDetail,
  artifactId: string,
  title: string,
  options: { expectedVersion?: number; source?: ArtifactRevision["source"] } = {},
  hooks: ArtifactRuntimeHooks = {},
): ArtifactMutationResult {
  normalizeArtifactState(detail);
  const artifact = requireArtifact(detail, artifactId);
  assertVersion(artifact, options.expectedVersion);
  const nextTitle = cleanTitle(title);
  ensureUniqueTitle(detail, nextTitle, artifactId);
  if (nextTitle === artifact.title) throw new ArtifactValidationError(`Artifact is already named "${nextTitle}"`);
  const previousTitle = artifact.title;
  const versionBefore = versionOf(artifact);
  artifact.title = nextTitle;
  artifact.version = versionBefore + 1;
  artifact.updatedAt = now();
  artifact.edited = true;
  const revision = storeRevision(detail, {
    id: createId("rev"),
    sessionId: detail.session.id,
    artifactId,
    createdAt: artifact.updatedAt,
    description: `Renamed ${previousTitle} to ${nextTitle}`,
    operation: "rename",
    source: options.source ?? "user",
    previousTitle,
    title: nextTitle,
    previousMarkdown: artifact.markdown,
    markdown: artifact.markdown,
    versionBefore,
    versionAfter: artifact.version,
  }, hooks);
  hooks.onArtifact?.(cloneArtifact(artifact));
  return { artifact: cloneArtifact(artifact), revision: structuredClone(revision) };
}

export function deleteArtifact(
  detail: SessionDetail,
  artifactId: string,
  options: { expectedVersion?: number; source?: ArtifactRevision["source"] } = {},
  hooks: ArtifactRuntimeHooks = {},
): ArtifactRevision {
  normalizeArtifactState(detail);
  const artifact = requireArtifact(detail, artifactId);
  assertVersion(artifact, options.expectedVersion);
  const previousArtifact = cloneArtifact(artifact);
  detail.artifacts = detail.artifacts.filter((item) => item.id !== artifactId);
  const revision = storeRevision(detail, {
    id: createId("rev"),
    sessionId: detail.session.id,
    artifactId,
    createdAt: now(),
    description: `Deleted ${artifact.title}`,
    operation: "delete",
    source: options.source ?? "user",
    previousTitle: artifact.title,
    previousMarkdown: artifact.markdown,
    markdown: "",
    versionBefore: versionOf(artifact),
    versionAfter: versionOf(artifact) + 1,
    previousArtifact,
  }, hooks);
  hooks.onArtifactDeleted?.(artifactId);
  return structuredClone(revision);
}

export function applyArtifactActions(
  detail: SessionDetail,
  actions: AgentArtifactAction[],
  hooks: ArtifactRuntimeHooks = {},
): ArtifactMutationResult[] {
  normalizeArtifactState(detail);
  if (actions.length > 12) throw new ArtifactValidationError("An agent response cannot perform more than 12 artifact actions");
  const artifactsBefore = structuredClone(detail.artifacts);
  const revisionsBefore = structuredClone(detail.artifactRevisions);
  const emitted: ArtifactMutationResult[] = [];
  const bufferedArtifacts: FinalArtifact[] = [];
  const bufferedDeleted: string[] = [];
  const bufferedRevisions: ArtifactRevision[] = [];
  const bufferedHooks: ArtifactRuntimeHooks = {
    onArtifact: (artifact) => bufferedArtifacts.push(artifact),
    onArtifactDeleted: (artifactId) => bufferedDeleted.push(artifactId),
    onRevision: (revision) => bufferedRevisions.push(revision),
  };
  try {
    for (const action of actions) {
      if (action.type === "artifact.create") {
        emitted.push(createArtifact(detail, action, "agent", bufferedHooks));
      } else if (action.type === "artifact.update") {
        if (action.expectedVersion == null) {
          throw new ArtifactValidationError("Agent artifact updates must include the version they were based on");
        }
        emitted.push(updateArtifactContent(detail, action.artifactId, action.markdown, {
          description: action.description,
          expectedVersion: action.expectedVersion,
          source: "agent",
        }, bufferedHooks));
      } else if (action.type === "artifact.rename") {
        if (action.expectedVersion == null) {
          throw new ArtifactValidationError("Agent artifact renames must include the version they were based on");
        }
        emitted.push(renameArtifact(detail, action.artifactId, action.title, {
          expectedVersion: action.expectedVersion,
          source: "agent",
        }, bufferedHooks));
      } else {
        if (action.expectedVersion == null) {
          throw new ArtifactValidationError("Agent artifact deletions must include the version they were based on");
        }
        const revision = deleteArtifact(detail, action.artifactId, {
          expectedVersion: action.expectedVersion,
          source: "agent",
        }, bufferedHooks);
        const deleted = revision.previousArtifact;
        if (deleted) emitted.push({ artifact: deleted, revision });
      }
    }
  } catch (error) {
    detail.artifacts = artifactsBefore;
    detail.artifactRevisions = revisionsBefore;
    throw error;
  }
  bufferedRevisions.forEach((revision) => hooks.onRevision?.(revision));
  bufferedArtifacts.forEach((artifact) => hooks.onArtifact?.(artifact));
  bufferedDeleted.forEach((artifactId) => hooks.onArtifactDeleted?.(artifactId));
  return emitted;
}

export function undoArtifactRevision(
  detail: SessionDetail,
  revisionId: string,
  hooks: ArtifactRuntimeHooks = {},
): FinalArtifact {
  normalizeArtifactState(detail);
  const revision = detail.artifactRevisions.find((item) => item.id === revisionId);
  if (!revision) throw new ArtifactValidationError(`Revision ${revisionId} not found`);
  if (revision.undoneAt) throw new ArtifactConflictError("This change has already been undone");
  const operation = revision.operation ?? "update";
  const current = detail.artifacts.find((item) => item.id === revision.artifactId);

  if (operation === "create") {
    if (!current) throw new ArtifactConflictError("The created artifact no longer exists");
    assertVersion(current, revision.versionAfter);
    detail.artifacts = detail.artifacts.filter((item) => item.id !== revision.artifactId);
    revision.undoneAt = now();
    hooks.onArtifactDeleted?.(revision.artifactId);
    return cloneArtifact(current);
  }

  if (operation === "delete") {
    if (current) throw new ArtifactConflictError("The deleted artifact has already been restored or replaced");
    if (!revision.previousArtifact) throw new ArtifactValidationError("The deleted artifact snapshot is unavailable");
    const restored = cloneArtifact(revision.previousArtifact);
    restored.version = (revision.versionAfter ?? versionOf(restored)) + 1;
    restored.updatedAt = now();
    detail.artifacts.push(restored);
    revision.undoneAt = restored.updatedAt;
    hooks.onArtifact?.(cloneArtifact(restored));
    return restored;
  }

  if (!current) throw new ArtifactConflictError("The artifact no longer exists");
  assertVersion(current, revision.versionAfter);
  if (current.markdown !== revision.markdown || (revision.title && current.title !== revision.title)) {
    throw new ArtifactConflictError("The artifact changed after this revision; undo would overwrite newer work");
  }
  current.markdown = revision.previousMarkdown;
  current.title = revision.previousTitle ?? current.title;
  current.version = versionOf(current) + 1;
  current.updatedAt = now();
  current.edited = true;
  revision.undoneAt = current.updatedAt;
  hooks.onArtifact?.(cloneArtifact(current));
  return cloneArtifact(current);
}
