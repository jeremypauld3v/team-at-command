import React, { Suspense, useEffect, useRef, useState } from 'react';
import { ImagePlus, MessageSquare, Save, Send, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type {
  AgentProfile,
  AgentUpdateInput,
  AiProviderId,
  ImageAttachment,
} from '../../../shared/types';
import { AI_PROVIDERS, AI_PROVIDER_LIST } from '../../../shared/aiProviders';
import { compressImageFiles, MAX_ATTACHMENTS } from '../imageUtils';

const LazyMarkdownView = React.lazy(() =>
  import('./MarkdownView').then((m) => ({ default: m.MarkdownView }))
);

interface AgentInspectorProps {
  agent: AgentProfile;
  companyProvider: AiProviderId;
  onClose: () => void;
  onSendChat: (
    agentId: string,
    message: string,
    attachments?: ImageAttachment[]
  ) => Promise<string>;
  onUpdateAgent: (agentId: string, patch: AgentUpdateInput) => Promise<void>;
}

const SHIRT_SWATCHES = ['#2a6f97', '#3a7d6b', '#c85a32', '#455a64', '#b56576', '#d9822b', '#2b7a78', '#52473d'];

export const AgentInspector: React.FC<AgentInspectorProps> = ({
  agent,
  companyProvider,
  onClose,
  onSendChat,
  onUpdateAgent,
}) => {
  const [tab, setTab] = useState<'chat' | 'edit'>('chat');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<
    Array<{ from: 'boss' | 'agent'; text: string; attachments?: ImageAttachment[] }>
  >([
    {
      from: 'agent',
      text: `Hey Boss! I'm ${agent.name} (${agent.role}). ${agent.speech}`,
    },
  ]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Customize form state
  const [name, setName] = useState(agent.name);
  const [role, setRole] = useState(agent.role);
  const [department, setDepartment] = useState(agent.department);
  const [modelTier, setModelTier] = useState<'fast' | 'pro'>(agent.modelTier);
  const [providerOverride, setProviderOverride] = useState<AiProviderId | ''>(
    agent.providerOverride || ''
  );
  const [modelOverride, setModelOverride] = useState(agent.modelOverride || '');
  const [systemPrompt, setSystemPrompt] = useState(agent.systemPrompt);
  const [shirt, setShirt] = useState(agent.avatar.shirt);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(agent.name);
    setRole(agent.role);
    setDepartment(agent.department);
    setModelTier(agent.modelTier);
    setProviderOverride(agent.providerOverride || '');
    setModelOverride(agent.modelOverride || '');
    setSystemPrompt(agent.systemPrompt);
    setShirt(agent.avatar.shirt);
    setAttachments([]);
    setMessages([
      {
        from: 'agent',
        text: `Hey Boss! I'm ${agent.name} (${agent.role}). ${agent.speech}`,
      },
    ]);
  }, [agent.id]);

  const effectiveProvider = providerOverride || companyProvider || 'gemini';
  const effectiveSpec = AI_PROVIDERS[effectiveProvider];

  const handlePickImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    try {
      const compressed = await compressImageFiles(files, attachments.length);
      setAttachments((prev) => [...prev, ...compressed].slice(0, MAX_ATTACHMENTS));
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { from: 'agent', text: err instanceof Error ? err.message : 'Could not attach image.' },
      ]);
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if ((!text && attachments.length === 0) || sending) return;
    const sentAtts = attachments.length ? [...attachments] : undefined;
    setInput('');
    setAttachments([]);
    setMessages((prev) => [
      ...prev,
      { from: 'boss', text: text || 'Attached screenshot(s)', attachments: sentAtts },
    ]);
    setSending(true);
    try {
      const reply = await onSendChat(agent.id, text, sentAtts);
      setMessages((prev) => [...prev, { from: 'agent', text: reply }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { from: 'agent', text: err instanceof Error ? err.message : 'Unable to reply right now.' },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateAgent(agent.id, {
        name,
        role,
        department,
        modelTier,
        providerOverride,
        modelOverride: modelOverride.trim(),
        systemPrompt,
        avatar: { shirt },
      });
      setTab('chat');
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="inspector-drawer" aria-label={`Inspect ${agent.name}`}>
      <div className="inspector-head">
        <div className="inspector-identity">
          <span
            className="avatar-dot"
            style={{ background: shirt, borderColor: agent.avatar.accent }}
          />
          <div>
            <h3>{agent.name}</h3>
            <p>
              {agent.role} · {agent.department}
            </p>
          </div>
        </div>
        <button type="button" className="icon-btn-muted" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>

      <div className="inspector-tabs">
        <button
          type="button"
          className={`insp-tab ${tab === 'chat' ? 'active' : ''}`}
          onClick={() => setTab('chat')}
        >
          <MessageSquare size={14} /> Desk Chat
        </button>
        <button
          type="button"
          className={`insp-tab ${tab === 'edit' ? 'active' : ''}`}
          onClick={() => setTab('edit')}
        >
          <SlidersHorizontal size={14} /> Customize Bot
        </button>
      </div>

      {tab === 'chat' ? (
        <>
          <div className="inspector-stats">
            <div>
              <small>Status</small>
              <strong>{agent.status.replace('_', ' ')}</strong>
            </div>
            <div>
              <small>AI Brain</small>
              <strong>
                {effectiveSpec.shortLabel} · {agent.modelTier.toUpperCase()}
              </strong>
            </div>
            <div>
              <small>Tokens</small>
              <strong>{agent.tokensUsed.toLocaleString()}</strong>
            </div>
            <div>
              <small>Cost</small>
              <strong>${agent.estimatedCostUsd.toFixed(4)}</strong>
            </div>
          </div>

          <div className="inspector-chat">
            {messages.map((m, idx) => (
              <div key={idx} className={`chat-bubble bubble-${m.from}`}>
                {m.attachments && m.attachments.length > 0 && (
                  <div className="chat-att-grid">
                    {m.attachments.map((att) => (
                      <img
                        key={att.id}
                        src={att.dataUrl}
                        alt={att.name}
                        className="chat-att-img"
                      />
                    ))}
                  </div>
                )}
                {m.from === 'agent' ? (
                  <Suspense fallback={<span>{m.text}</span>}>
                    <LazyMarkdownView content={m.text} variant="compact" />
                  </Suspense>
                ) : (
                  m.text
                )}
              </div>
            ))}
            {sending && (
              <div className="chat-bubble bubble-agent">
                <Sparkles size={13} /> Thinking at desk...
              </div>
            )}
          </div>

          {attachments.length > 0 && (
            <div className="attachment-strip inspector-att-strip">
              {attachments.map((att) => (
                <div key={att.id} className="attachment-chip">
                  <img src={att.dataUrl} alt={att.name} />
                  <span>{att.name.slice(0, 14)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form className="inspector-form" onSubmit={handleSubmitChat}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              data-testid="inspector-image-input"
              onChange={handlePickImages}
            />
            <button
              type="button"
              className="btn-mic"
              title="Attach screenshot or reference image"
              aria-label="Attach image to desk chat"
              disabled={attachments.length >= MAX_ATTACHMENTS || sending}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus size={15} />
            </button>
            <input
              type="text"
              className="text-input"
              placeholder={`Message ${agent.name} (or attach screenshot)...`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              type="submit"
              className="btn-primary-sm"
              disabled={sending || (!input.trim() && attachments.length === 0)}
            >
              <Send size={15} />
            </button>
          </form>
        </>
      ) : (
        <form className="inspector-edit-form" onSubmit={handleSaveProfile}>
          <div className="form-grid-2">
            <label className="mini-field">
              <span>Name</span>
              <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="mini-field">
              <span>Role</span>
              <input className="text-input" value={role} onChange={(e) => setRole(e.target.value)} />
            </label>
          </div>
          <div className="form-grid-2">
            <label className="mini-field">
              <span>Department</span>
              <input
                className="text-input"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </label>
            <label className="mini-field">
              <span>Model Tier</span>
              <select
                className="text-input"
                value={modelTier}
                onChange={(e) => setModelTier(e.target.value as 'fast' | 'pro')}
              >
                <option value="fast">Fast Tier</option>
                <option value="pro">Pro / Coding Tier</option>
              </select>
            </label>
          </div>
          <div className="form-grid-2">
            <label className="mini-field">
              <span>AI Provider Override</span>
              <select
                className="text-input"
                value={providerOverride}
                onChange={(e) => setProviderOverride(e.target.value as AiProviderId | '')}
              >
                <option value="">Company Default ({AI_PROVIDERS[companyProvider].shortLabel})</option>
                {AI_PROVIDER_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="mini-field">
              <span>Custom Model ID (Optional)</span>
              <input
                className="text-input"
                placeholder={`Default (${modelTier === 'pro' ? effectiveSpec.defaultProModel : effectiveSpec.defaultFastModel})`}
                value={modelOverride}
                onChange={(e) => setModelOverride(e.target.value)}
              />
              <div className="model-presets-row">
                {Array.from(new Set([...effectiveSpec.proModels, ...effectiveSpec.fastModels]))
                  .slice(0, 4)
                  .map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`model-preset-chip ${modelOverride === m ? 'active' : ''}`}
                      onClick={() => setModelOverride(modelOverride === m ? '' : m)}
                    >
                      {m}
                    </button>
                  ))}
              </div>
            </label>
          </div>
          <div className="mini-field">
            <span>Outfit Color</span>
            <div className="swatch-row">
              {SHIRT_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  className={`swatch-btn ${shirt === col ? 'active' : ''}`}
                  style={{ background: col }}
                  onClick={() => setShirt(col)}
                />
              ))}
            </div>
          </div>
          <label className="mini-field">
            <span>System Instructions</span>
            <textarea
              rows={3}
              className="input-note"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary-sm" disabled={saving}>
            <Save size={14} /> {saving ? 'Saving...' : 'Save Bot Profile'}
          </button>
        </form>
      )}
    </aside>
  );
};
