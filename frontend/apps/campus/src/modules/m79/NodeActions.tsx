import {
  EdgeNodeInputSchema,
  type EdgeCodeIssued,
  type EdgeNode,
  type EdgeNodeInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useAddEdgeNode,
  useMe,
  useNewEdgeCode,
  useRemoveEdgeNode,
  useRenameEdgeNode,
  useRetireEdgeNode,
} from "@nexus/services";
import { Checkbox, Input } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { CodeDialog } from "./CodeDialog";

const EMPTY: EdgeNodeInput = { name: "", siteLabel: "" };
const useMayManage = () => useMe().data?.permissions.includes("m79.edge.manage") ?? false;

/** Adds a server and shows its joining code once (D276). */
export function AddNode() {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddEdgeNode();
  const [form, setForm] = useState(EMPTY);
  const [issued, setIssued] = useState<EdgeCodeIssued | null>(null);
  const input = EdgeNodeInputSchema.safeParse(form).data;
  if (!useMayManage()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m79.node.add")}
        title={t("m79.node.add")}
        description={t("m79.node.addBody")}
        ready={input !== undefined}
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined &&
          action.run(async () => {
            setIssued(await add.mutateAsync(input));
            add.reset();
          }, "m79.node.added")
        }
      >
        <NodeFields form={form} onChange={setForm} />
      </ConfirmButton>
      <ActionResult action={action} />
      <CodeDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

function NodeFields({
  form,
  onChange,
}: {
  readonly form: EdgeNodeInput;
  readonly onChange: (form: EdgeNodeInput) => void;
}) {
  const t = useText();
  return (
    <div className="space-y-3">
      <Input
        label={t("m79.node.name")}
        className="min-h-11"
        maxLength={100}
        value={form.name}
        onChange={(event) => onChange({ ...form, name: event.target.value })}
      />
      <Input
        label={t("m79.node.place")}
        className="min-h-11"
        maxLength={100}
        value={form.siteLabel}
        onChange={(event) => onChange({ ...form, siteLabel: event.target.value })}
      />
    </div>
  );
}

/** Rename, get a new code, remove or retire; a retired server has none of them. */
export function NodeActions({ node }: { readonly node: EdgeNode }) {
  const t = useText();
  const action = useOnlineAction();
  const rename = useRenameEdgeNode();
  const [form, setForm] = useState(EMPTY);
  const input = EdgeNodeInputSchema.safeParse(form).data;
  if (!useMayManage()) return null;
  return (
    <div className="space-y-2">
      {node.status !== "retired" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m79.node.rename")}
            confirmLabel={t("common.save")}
            title={t("m79.node.renameTitle", { name: node.name })}
            description={t("m79.node.renameBody")}
            ready={input !== undefined}
            onOpen={() => setForm({ name: node.name, siteLabel: node.siteLabel })}
            onConfirm={async () =>
              input !== undefined &&
              action.run(() => rename.mutateAsync({ id: node.id, input }), "m79.action.saved")
            }
          >
            <NodeFields form={form} onChange={setForm} />
          </ConfirmButton>
          {node.status === "enrolling" ? (
            <NotJoined node={node} action={action} />
          ) : (
            <Retire node={node} action={action} />
          )}
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}

interface PartProps {
  readonly node: EdgeNode;
  readonly action: OnlineAction;
}

function NotJoined({ node, action }: PartProps) {
  const t = useText();
  const renew = useNewEdgeCode();
  const remove = useRemoveEdgeNode();
  const [issued, setIssued] = useState<EdgeCodeIssued | null>(null);
  return (
    <>
      <ConfirmButton
        action={action}
        label={t("m79.code.new")}
        title={t("m79.code.newTitle", { name: node.name })}
        description={t("m79.code.newBody")}
        onConfirm={() =>
          action.run(async () => {
            setIssued(await renew.mutateAsync(node.id));
            renew.reset();
          }, "m79.node.added")
        }
      />
      <ConfirmButton
        action={action}
        label={t("m79.node.remove")}
        title={t("m79.node.removeTitle", { name: node.name })}
        description={t("m79.node.removeBody")}
        danger
        onConfirm={() => action.run(() => remove.mutateAsync(node.id), "m79.action.saved")}
      />
      <CodeDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}

function Retire({ node, action }: PartProps) {
  const t = useText();
  const retire = useRetireEdgeNode();
  const [loseWaiting, setLoseWaiting] = useState(false);
  return (
    <ConfirmButton
      action={action}
      label={t("m79.node.retire")}
      title={t("m79.node.retireTitle", { name: node.name })}
      description={t("m79.node.retireBody")}
      danger
      onOpen={() => setLoseWaiting(false)}
      onConfirm={() =>
        action.run(
          () => retire.mutateAsync({ id: node.id, input: { loseWaiting } }),
          "m79.action.saved",
        )
      }
    >
      <Checkbox
        label={t("m79.node.loseWaiting")}
        checked={loseWaiting}
        onCheckedChange={(on) => setLoseWaiting(on === true)}
      />
    </ConfirmButton>
  );
}
