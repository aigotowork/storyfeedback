import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { composer, ComposerError, type Attachment, type Probe } from 'opencode-composer-bridge';
import { CopyIcon, ShareIcon } from '@storybook/icons';
import { Button } from 'storybook/internal/components';

const BridgeContext = createContext<{
  state: Probe;
  busy: boolean;
  attach: (input: Attachment) => Promise<void>;
  copy: (input: Attachment) => Promise<void>;
} | null>(null);

export function ComposerBridge({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Probe>({ available: false, reason: 'unreachable' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    let probing = false;
    const probe = async () => {
      if (probing) return;
      probing = true;
      try {
        const result = await composer.probe();
        if (active) setState(result);
      } catch {
        if (active) setState({ available: false, reason: 'unreachable' });
      } finally {
        probing = false;
      }
    };
    void probe();
    window.addEventListener('focus', probe);
    return () => {
      active = false;
      window.removeEventListener('focus', probe);
    };
  }, []);
  const attach = async (input: Attachment) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      const images = state.available && state.capabilities.image ? input.images : [];
      const receipt = await composer.attach({ ...input, images });
      setNotice(!receipt.images && input.images?.length ? 'Added to draft. Image linked only.' : 'Added to draft.');
    } catch (error) {
      const code = error instanceof ComposerError ? error.code : 'unconfirmed';
      setNotice(
        code === 'unconfirmed' || code === 'session_changed'
          ? 'Check the OpenCode draft before retrying.'
          : code === 'composer_unavailable'
            ? 'Open an editable OpenCode conversation.'
            : `Could not add to draft (${code}).`,
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const copy = async (input: Attachment) => {
    try {
      await navigator.clipboard.writeText(input.comment);
      setNotice('Context copied. Paste it into your agent prompt.');
    } catch (error) {
      setNotice(error instanceof Error ? `Could not copy: ${error.message}` : 'Could not copy context.');
    }
  };
  return (
    <BridgeContext.Provider value={{ state, busy, attach, copy }}>
      {children}
      <span
        role="status"
        style={{
          position: 'fixed',
          bottom: 12,
          right: 12,
          zIndex: 100,
          background: 'Canvas',
          color: 'CanvasText',
          borderRadius: 4,
          fontSize: 11,
          padding: notice ? 8 : 0,
        }}
      >
        {notice}
      </span>
    </BridgeContext.Provider>
  );
}

export function ComposerButton({ input, kind }: { input: () => Attachment; kind: string }) {
  const bridge = useContext(BridgeContext);
  if (!bridge) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="small"
        padding="small"
        ariaLabel={`Copy ${kind} context`}
        tooltip={`Copy ${kind} context`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void bridge.copy(input());
        }}
      >
        <CopyIcon />
      </Button>
      {bridge.state.available && (
        <Button
          variant="ghost"
          size="small"
          padding="small"
          ariaLabel={`Add ${kind} to OpenCode draft`}
          tooltip={`Add ${kind} to OpenCode draft · ${bridge.state.target.label}`}
          disabled={bridge.busy}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void bridge.attach(input());
          }}
        >
          <ShareIcon />
        </Button>
      )}
    </>
  );
}
