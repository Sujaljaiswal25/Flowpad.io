"use client";

// Development-only gallery of the shared UI primitives (/dev/ui; the page 404s unless
// IS_DEV). Hover and focus states are forced with data-preview so screenshots show them.
import { PRESENCE_COLORS } from "@repo/common";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Menu as MenuIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Redo2,
  Settings,
  Square,
  Trash2,
  Undo2,
} from "lucide-react";
import { useCallback, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Avatar } from "@/shared/ui/Avatar";
import { Badge } from "@/shared/ui/Badge";
import { Button } from "@/shared/ui/Button";
import { IconButton } from "@/shared/ui/IconButton";
import { Kbd, KbdCombo } from "@/shared/ui/Kbd";
import { Menu, type MenuEntry, type MenuPlacement } from "@/shared/ui/Menu";
import { Modal } from "@/shared/ui/Modal";
import { Popover } from "@/shared/ui/Popover";
import modalStyles from "@/shared/ui/Modal.module.css";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select } from "@/shared/ui/Select";
import { Skeleton } from "@/shared/ui/Skeleton";
import { Spinner } from "@/shared/ui/Spinner";
import { StatusMessage, type Status } from "@/shared/ui/StatusMessage";
import { Switch } from "@/shared/ui/Switch";
import { TextField } from "@/shared/ui/TextField";
import { ThemeToggle } from "@/shared/ui/ThemeToggle";
import { Tooltip } from "@/shared/ui/Tooltip";
import styles from "./UiGallery.module.css";

const LONG =
  "A very long label that keeps going to show how the component wraps or truncates its text";
const VARIANTS = ["primary", "secondary", "ghost", "danger"] as const;
const PLACEMENTS: MenuPlacement[] = ["bottom-start", "bottom-end", "top-start", "top-end"];
const noop = () => {};

const MENU_ITEMS: MenuEntry[] = [
  { kind: "item", label: "Rename", icon: <Pencil size={16} />, onSelect: noop },
  {
    kind: "item",
    label: "Duplicate",
    icon: <Copy size={16} />,
    shortcut: ["Ctrl", "D"],
    onSelect: noop,
  },
  {
    kind: "item",
    label: "Export (disabled)",
    icon: <Download size={16} />,
    disabled: true,
    onSelect: noop,
  },
  { kind: "separator" },
  { kind: "link", label: "Settings (link)", icon: <Settings size={16} />, href: "/dev/ui" },
  {
    kind: "link",
    label: "Disabled link",
    icon: <LogOut size={16} />,
    href: "/dev/ui",
    disabled: true,
  },
  { kind: "separator" },
  { kind: "item", label: "Delete", icon: <Trash2 size={16} />, danger: true, onSelect: noop },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.rowLabel}>{label}</span>
      <div className={styles.items}>{children}</div>
    </div>
  );
}

function Buttons() {
  return (
    <Section title="Button">
      {VARIANTS.map((variant) => (
        <Row key={variant} label={variant}>
          <Button variant={variant}>Default</Button>
          <Button variant={variant} data-preview="hover">
            Hover
          </Button>
          <Button variant={variant} data-preview="focus">
            Focus
          </Button>
          <Button variant={variant} disabled>
            Disabled
          </Button>
          <Button variant={variant} loading>
            Loading
          </Button>
          <Button variant={variant} icon={<Plus size={16} />}>
            With icon
          </Button>
        </Row>
      ))}
      <Row label="sizes">
        <Button size="sm">Small</Button>
        <Button size="md">Medium</Button>
        <Button size="lg">Large</Button>
      </Row>
      <Row label="as link">
        <Button href="/dev/ui" variant="secondary">
          Link
        </Button>
        <Button href="/dev/ui" variant="secondary" disabled>
          Disabled link
        </Button>
      </Row>
      <Row label="long text">
        <div className={styles.narrow}>
          <Button variant="secondary">{LONG}</Button>
        </div>
      </Row>
      <Row label="full width">
        <div className={styles.narrow}>
          <Button fullWidth>Full width</Button>
        </div>
      </Row>
    </Section>
  );
}

function IconButtons() {
  const [pressed, setPressed] = useState(true);
  return (
    <Section title="IconButton and Tooltip">
      <Row label="states">
        <IconButton aria-label="Undo" icon={<Undo2 size={18} />} />
        <IconButton aria-label="Undo (hover)" icon={<Undo2 size={18} />} data-preview="hover" />
        <IconButton aria-label="Undo (focus)" icon={<Undo2 size={18} />} data-preview="focus" />
        <IconButton
          aria-label="Lock tool"
          icon={<Lock size={18} />}
          pressed={pressed}
          onClick={() => setPressed((p) => !p)}
        />
        <IconButton aria-label="Redo" icon={<Redo2 size={18} />} disabled />
        <IconButton aria-label="More" icon={<MoreHorizontal size={18} />} variant="secondary" />
        <IconButton
          aria-label="More (disabled)"
          icon={<MoreHorizontal size={18} />}
          variant="secondary"
          disabled
        />
      </Row>
      <Row label="sizes">
        <IconButton aria-label="Small" icon={<Square size={14} />} size="sm" />
        <IconButton aria-label="Medium" icon={<Square size={18} />} size="md" />
        <IconButton aria-label="Large" icon={<Square size={20} />} size="lg" />
      </Row>
      <Row label="tooltips">
        <span data-gallery="tooltip">
          <IconButton
            aria-label="Rectangle"
            icon={<Square size={18} />}
            tooltip
            shortcut={["R"]}
            keepCanvasFocus
          />
        </span>
        <IconButton aria-label="Undo" icon={<Undo2 size={18} />} tooltip shortcut={["Ctrl", "Z"]} />
        <IconButton
          aria-label="Settings"
          icon={<Settings size={18} />}
          tooltip={LONG}
          tooltipPlacement="bottom"
        />
        <Tooltip content="A tooltip on a text button" shortcut={["Ctrl", "Shift", "E"]}>
          <Button variant="ghost">Text trigger</Button>
        </Tooltip>
      </Row>
    </Section>
  );
}

function Fields() {
  const [name, setName] = useState("Asha");
  const [password, setPassword] = useState("hunter22");
  const [shown, setShown] = useState(false);
  const [role, setRole] = useState("editor");
  return (
    <Section title="TextField and Select">
      <div className={styles.grid}>
        <TextField id="g-name" label="Name" value={name} onChange={setName} />
        <TextField
          id="g-hover"
          label="Hover"
          value=""
          placeholder="Placeholder"
          onChange={noop}
          data-preview="hover"
        />
        <TextField
          id="g-focus"
          label="Focus"
          value="Focused"
          onChange={noop}
          data-preview="focus"
        />
        <TextField
          id="g-hint"
          label="With hint"
          value=""
          onChange={noop}
          hint="8 to 128 characters"
        />
        <TextField
          id="g-error"
          label="Error"
          value="not-an-email"
          onChange={noop}
          error="Enter a valid email address."
        />
        <TextField id="g-disabled" label="Disabled" value="Read only" onChange={noop} disabled />
        <TextField
          id="g-password"
          label="Password (trailing slot)"
          type={shown ? "text" : "password"}
          value={password}
          onChange={setPassword}
          trailing={
            <IconButton
              aria-label={shown ? "Hide password" : "Show password"}
              icon={shown ? <EyeOff size={16} /> : <Eye size={16} />}
              size="sm"
              pressed={shown}
              onClick={() => setShown((s) => !s)}
            />
          }
        />
        <TextField id="g-long" label={LONG} value={LONG} onChange={noop} error={LONG} />
        <Select
          id="g-role"
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { value: "editor", label: "Editor" },
            { value: "viewer", label: "Viewer" },
            { value: "owner", label: "Owner (disabled option)", disabled: true },
          ]}
        />
        <Select
          id="g-sel-hover"
          label="Hover"
          value="a"
          onChange={noop}
          options={[{ value: "a", label: "Option" }]}
          data-preview="hover"
        />
        <Select
          id="g-sel-focus"
          label="Focus"
          value="a"
          onChange={noop}
          options={[{ value: "a", label: "Option" }]}
          data-preview="focus"
        />
        <Select
          id="g-sel-error"
          label="Error"
          value="a"
          onChange={noop}
          options={[{ value: "a", label: "Option" }]}
          error="Pick another role."
        />
        <Select
          id="g-sel-disabled"
          label="Disabled"
          value="a"
          onChange={noop}
          options={[{ value: "a", label: "Option" }]}
          disabled
        />
        <Select
          id="g-sel-long"
          label="Long option"
          value="a"
          onChange={noop}
          options={[{ value: "a", label: LONG }]}
          hint="Sort order"
        />
      </div>
    </Section>
  );
}

type Align = "left" | "center" | "right";

function Choices() {
  const [on, setOn] = useState(true);
  const [align, setAlign] = useState<Align>("left");
  const [width, setWidth] = useState<"1" | "2" | "4">("2");
  const [view, setView] = useState<"grid" | "list">("grid");
  const alignOptions = [
    { value: "left", label: "Align left", icon: <AlignLeft size={16} />, iconOnly: true },
    { value: "center", label: "Align center", icon: <AlignCenter size={16} />, iconOnly: true },
    { value: "right", label: "Align right", icon: <AlignRight size={16} />, iconOnly: true },
  ] as const;
  return (
    <Section title="Switch and SegmentedControl">
      <Row label="switch">
        <Switch checked={on} onChange={setOn} label="Edit link" />
        <Switch checked={false} onChange={noop} label="Off" />
        <Switch checked={true} onChange={noop} label="Hover" data-preview="hover" />
        <Switch checked={false} onChange={noop} label="Focus" data-preview="focus" />
        <Switch checked={true} onChange={noop} label="Disabled on" disabled />
        <Switch checked={false} onChange={noop} label="Disabled off" disabled />
      </Row>
      <Row label="long label">
        <div className={styles.narrow}>
          <Switch checked={on} onChange={setOn} label={LONG} />
        </div>
      </Row>
      <Row label="segmented">
        <SegmentedControl
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: "grid", label: "Grid" },
            { value: "list", label: "List" },
          ]}
        />
        <SegmentedControl
          label="Text align"
          value={align}
          onChange={setAlign}
          options={alignOptions}
          keepCanvasFocus
        />
        <SegmentedControl
          label="Stroke width (one option disabled)"
          value={width}
          onChange={setWidth}
          size="sm"
          options={[
            { value: "1", label: "Thin" },
            { value: "2", label: "Bold" },
            { value: "4", label: "Extra bold", disabled: true },
          ]}
        />
        <SegmentedControl<Align>
          label="Mixed (nothing checked)"
          value={null}
          onChange={noop}
          options={alignOptions}
        />
        <SegmentedControl<Align>
          label="Disabled"
          value="left"
          onChange={noop}
          options={alignOptions}
          disabled
        />
      </Row>
      <Row label="long labels">
        <div className={styles.narrow}>
          <SegmentedControl<"a" | "b">
            label="Long"
            value="a"
            onChange={noop}
            options={[
              { value: "a", label: LONG },
              { value: "b", label: "Short" },
            ]}
          />
        </div>
      </Row>
    </Section>
  );
}

function Menus() {
  return (
    <Section title="Menu">
      <Row label="placements">
        {PLACEMENTS.map((placement) => (
          <Menu
            key={placement}
            label={`Menu ${placement}`}
            trigger={placement}
            placement={placement}
            items={MENU_ITEMS}
          />
        ))}
      </Row>
      <Row label="states">
        <span data-gallery="menu">
          <Menu label="Options" trigger="Opened by ui-shots" items={MENU_ITEMS} />
        </span>
        <Menu
          label="Main menu"
          trigger={<MenuIcon size={18} />}
          iconOnly
          items={MENU_ITEMS}
          keepCanvasFocus
        />
        <Menu label="Hover" trigger="Hover" items={MENU_ITEMS} data-preview="hover" />
        <Menu label="Focus" trigger="Focus" items={MENU_ITEMS} data-preview="focus" />
        <Menu label="Disabled" trigger="Disabled" items={MENU_ITEMS} disabled />
      </Row>
      <Row label="long text">
        <Menu
          label="Long"
          trigger={LONG.slice(0, 40)}
          items={[
            { kind: "item", label: LONG, onSelect: noop },
            { kind: "separator" },
            { kind: "item", label: "Delete forever", danger: true, onSelect: noop },
          ]}
        />
      </Row>
      <div className={styles.edgeRight}>
        <Menu label="Near the right edge" trigger="Right edge (bottom-start)" items={MENU_ITEMS} />
      </div>
    </Section>
  );
}

function PopoverForm({ close }: { close: () => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        close();
      }}
      className={styles.popoverForm}
    >
      <TextField id="g-popover-input" label="Name" value={value} onChange={setValue} />
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  );
}

function Popovers() {
  return (
    <Section title="Popover">
      <Row label="Placements">
        {PLACEMENTS.map((placement) => (
          <Popover
            key={placement}
            label={`Popover ${placement}`}
            trigger={placement}
            placement={placement}
          >
            {(close) => <PopoverForm close={close} />}
          </Popover>
        ))}
      </Row>
      <Row label="Icon-only, states">
        <Popover label="More" trigger={<Plus size={14} />} triggerLabel="More options">
          {(close) => <PopoverForm close={close} />}
        </Popover>
        <Popover label="Hover" trigger="Hover" data-preview="hover">
          {(close) => <PopoverForm close={close} />}
        </Popover>
        <Popover label="Focus" trigger="Focus" data-preview="focus">
          {(close) => <PopoverForm close={close} />}
        </Popover>
        <Popover label="Disabled" trigger="Disabled" disabled>
          {(close) => <PopoverForm close={close} />}
        </Popover>
      </Row>
    </Section>
  );
}

function Display() {
  return (
    <Section title="Kbd, Badge, Avatar, Spinner, Skeleton">
      <Row label="kbd">
        <Kbd>Esc</Kbd>
        <KbdCombo keys={["Ctrl", "Shift", "Z"]} />
        <KbdCombo keys={["⌘", "K"]} />
      </Row>
      <Row label="badge">
        <Badge>Neutral</Badge>
        <Badge variant="accent">Editor</Badge>
        <Badge variant="success">Saved</Badge>
        <Badge variant="warning">Saving…</Badge>
        <Badge variant="danger">Offline</Badge>
        <span className={styles.narrow}>
          <Badge>{LONG}</Badge>
        </span>
      </Row>
      <Row label="avatar">
        {PRESENCE_COLORS.slice(0, 6).map((color, i) => (
          <Avatar
            key={color}
            name={["Asha Rao", "Ben", "Chloé Dubois", "😀 Dan", "李 小龙", "Émile Zola"][i]!}
            color={color}
          />
        ))}
        <Avatar name="Neutral Person" />
        <Avatar name="" />
        <Avatar name="Not A Palette Colour" color="red" />
        <Avatar name="Small" size="sm" />
        <Avatar name="Large Avatar" size="lg" color={PRESENCE_COLORS[0]} label="You" />
        <Avatar name={LONG} />
      </Row>
      <Row label="spinner">
        <Spinner size="sm" />
        <Spinner />
        <Spinner size="lg" />
        <span className={styles.accentText}>
          <Spinner label="Loading canvas" />
        </span>
      </Row>
      <Row label="skeleton">
        <div className={styles.card}>
          <Skeleton height={100} />
          <Skeleton width="70%" />
          <Skeleton width="40%" height={12} />
        </div>
        <Skeleton round width={32} height={32} />
      </Row>
    </Section>
  );
}

function Toasts() {
  const [a, setA] = useState<Status | null>({ text: "Copied to clipboard", error: false });
  const [b, setB] = useState<Status | null>({
    text: `Could not copy: ${LONG}. Use Export PNG instead.`,
    error: true,
  });
  const clearA = useCallback(() => setA(null), []);
  const clearB = useCallback(() => setB(null), []);
  return (
    <Section title="Toast (StatusMessage with the shared queue)">
      <Row label="trigger">
        <Button
          variant="secondary"
          onClick={() => setA({ text: "Copied to clipboard", error: false })}
        >
          Success
        </Button>
        <Button
          variant="secondary"
          onClick={() => setB({ text: "Copy failed. Try Export PNG.", error: true })}
        >
          Error
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setA({ text: "First message", error: false });
            setB({ text: "Second message waits for the first", error: true });
          }}
        >
          Two at once (queued)
        </Button>
      </Row>
      <div className={styles.toastStage}>
        <StatusMessage status={a} onDismiss={clearA} />
        <StatusMessage status={b} onDismiss={clearB} />
      </div>
    </Section>
  );
}

function Modals() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState("");
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  return (
    <Section title="Modal">
      <Row label="dialog">
        <Button ref={opener} variant="secondary" onClick={() => setOpen(true)}>
          Open modal
        </Button>
      </Row>
      {open && (
        <div className={styles.modalStage}>
          <Modal
            title="Delete “Quarterly planning”?"
            onClose={close}
            footer={
              <>
                <Button variant="secondary" onClick={close}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={close}>
                  Delete
                </Button>
              </>
            }
          >
            <p className={modalStyles.text}>
              This permanently deletes the canvas for everyone. This cannot be undone.
            </p>
            <TextField
              id="g-modal"
              label="Type the name to confirm"
              value={value}
              onChange={setValue}
            />
            {Array.from({ length: 12 }, (_, i) => (
              <p key={i} className={modalStyles.text}>
                Scrolling body line {i + 1}: the title and the buttons stay visible.
              </p>
            ))}
          </Modal>
        </div>
      )}
    </Section>
  );
}

export function UiGallery() {
  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <h1 className={styles.title}>UI primitives</h1>
        <ThemeToggle variant="segmented" />
        <ThemeToggle variant="icon" />
      </header>
      <Buttons />
      <IconButtons />
      <Fields />
      <Choices />
      <Menus />
      <Popovers />
      <Display />
      <Toasts />
      <Modals />
    </main>
  );
}
