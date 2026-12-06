import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer } from '@astryxdesign/core/Drawer';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ArrowRight, ArrowSquareOut, PaperPlaneRight, Sparkle } from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../api/client';
import { cleanSchemeTitle, formatRuleLabel } from '../utils/formatters';
import type {
  AssistantActionChip,
  AssistantChatResponse,
  AssistantSessionSummary,
} from '../types/api';

interface ChatItem {
  role: 'user' | 'assistant';
  content: string;
  citations?: AssistantChatResponse['citations'];
  actions?: AssistantActionChip[];
  cannotVerify?: string | null;
  disclaimer?: string;
}

const LANGUAGE_PILLS: Array<{ value: 'en' | 'hi' | 'mr'; label: string }> = [
  { value: 'en', label: 'EN' },
  { value: 'hi', label: 'HI' },
  { value: 'mr', label: 'MR' },
];

const STARTER_PROMPTS = [
  'What documents are needed for Income Certificate?',
  'Am I eligible for Domicile Certificate?',
  'Check status of my pending applications',
];

function renderFormattedLine(line: string): ReactNode {
  const cleanHeading = line.replace(/^#{1,4}\s+/, '');
  const parts = cleanHeading.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={idx}>{part.slice(2, -2)}</strong>
    ) : (
      part
    ),
  );
}

function FormattedAssistantText({ content }: { content: string }) {
  const lines = formatRuleLabel(content).split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13.5, lineHeight: 1.5 }}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <span key={i} style={{ height: 4 }} />;
        const isHeading = /^#{1,4}\s+/.test(trimmed);
        return (
          <span key={i} style={isHeading ? { fontWeight: 600 } : undefined}>
            {renderFormattedLine(trimmed)}
          </span>
        );
      })}
    </div>
  );
}

export function KinodocAssistantDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || messages.length > 0) return;
    let active = true;
    void apiRequest<AssistantSessionSummary[]>('/assistant/sessions')
      .then((sessions) => {
        if (!active || sessions.length === 0) return;
        const latest = sessions[0];
        setConversationId(latest.conversation_id);
        setLanguage((latest.language as 'en' | 'hi' | 'mr') || 'en');
        setMessages(
          latest.turns.map((t) => ({
            role: t.role === 'user' ? 'user' : 'assistant',
            content: t.content,
            citations: t.citations,
            actions: t.suggested_actions,
          })),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, messages.length]);

  async function sendQuestion(questionText?: string) {
    const text = (questionText ?? input).trim();
    if (!text) return;
    setError(null);
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setIsSending(true);
    try {
      const res = await apiRequest<AssistantChatResponse>('/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          language,
          conversation_id: conversationId,
          current_route: `${location.pathname}${location.search}`,
          active_service_slug: searchParams.get('service'),
          active_application_id:
            location.pathname.match(/^\/citizen\/applications\/([^/]+)$/)?.[1] ?? null,
        }),
      });
      setConversationId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.answer,
          citations: res.citations,
          actions: res.suggested_actions,
          cannotVerify: res.cannot_verify_notice,
          disclaimer: res.preliminary_disclaimer,
        },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Assistant request failed.');
    } finally {
      setIsSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion();
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (input.trim() && !isSending) {
        void sendQuestion();
      }
    }
  }

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="Kinodoc Assistant"
      side="end"
      width={460}
    >
      <div className="kd-assistant-shell">
        {/* Header */}
        <HStack justify="between" align="center" gap={2}>
          <HStack gap={2} align="center">
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 10,
                backgroundColor: 'var(--kd-tile-blue)',
                color: 'var(--color-accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Sparkle size={16} weight="light" />
            </span>
            <VStack gap={0}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                Kinodoc Assistant
              </Text>
              <Text type="supporting" color="secondary">
                Scheme &amp; document guidance
              </Text>
            </VStack>
          </HStack>

          <Button
            label="Close"
            size="sm"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          />
        </HStack>

        {/* Language Segmented Selector & Reset */}
        <HStack justify="between" align="center" gap={2}>
          <div className="kd-segmented-group" role="radiogroup" aria-label="Assistant language">
            {LANGUAGE_PILLS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={language === opt.value}
                className={`kd-segmented-btn ${language === opt.value ? 'kd-segmented-btn--active' : ''}`}
                onClick={() => setLanguage(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            label="New chat"
            size="sm"
            variant="secondary"
            onClick={() => {
              setConversationId(null);
              setMessages([]);
            }}
          />
        </HStack>

        <Divider />

        {/* Calm #F5F7FA Message Well */}
        <div className="kd-chat-well">
          {messages.length === 0 ? (
            <VStack gap={3}>
              <Text type="supporting" color="secondary" weight="medium">
                Ask about scheme eligibility, documents, or application milestones:
              </Text>
              <div className="kd-surface-card">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="kd-data-row kd-data-row--interactive"
                    style={{
                      width: '100%',
                      borderInline: 'none',
                      borderTop: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                    }}
                    onClick={() => void sendQuestion(prompt)}
                  >
                    <Text type="supporting" weight="medium">
                      {prompt}
                    </Text>
                    <ArrowRight size={14} weight="bold" color="var(--color-accent)" />
                  </button>
                ))}
              </div>
            </VStack>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`kd-chat-bubble ${
                  m.role === 'user' ? 'kd-chat-bubble--user' : 'kd-chat-bubble--assistant'
                }`}
              >
                {m.role === 'user' ? (
                  <span style={{ whiteSpace: 'pre-wrap' }}>{m.content}</span>
                ) : (
                  <VStack gap={3}>
                    <FormattedAssistantText content={m.content} />

                    {m.cannotVerify ? (
                      <Banner status="warning" title={m.cannotVerify} collapsible={false} />
                    ) : null}

                    {m.actions && m.actions.length > 0 ? (
                      <HStack gap={2} wrap="wrap">
                        {m.actions.map((chip, aIdx) => (
                          <button
                            key={`${chip.route}-${aIdx}`}
                            type="button"
                            className="kd-action-chip"
                            onClick={() => {
                              onOpenChange(false);
                              navigate(chip.route);
                            }}
                          >
                            <span>{cleanSchemeTitle(chip.label)}</span>
                            <span className="kd-action-chip__arrow" aria-hidden="true">
                              <ArrowRight size={11} weight="bold" />
                            </span>
                          </button>
                        ))}
                      </HStack>
                    ) : null}

                    {m.citations && m.citations.length > 0 ? (
                      <HStack gap={2} wrap="wrap" align="center">
                        {m.citations.map((c, cIdx) =>
                          c.url ? (
                            <a
                              key={cIdx}
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="kd-subtle-action-link"
                            >
                              <ArrowSquareOut size={13} weight="light" />
                              <span>{cleanSchemeTitle(c.title)}</span>
                            </a>
                          ) : (
                            <Badge key={cIdx} label={cleanSchemeTitle(c.title)} variant="neutral" />
                          ),
                        )}
                      </HStack>
                    ) : null}

                    {m.disclaimer ? (
                      <Text type="supporting" color="secondary">
                        {m.disclaimer}
                      </Text>
                    ) : null}
                  </VStack>
                )}
              </div>
            ))
          )}
        </div>

        {error ? <Banner status="error" title={error} collapsible={false} /> : null}

        {/* Compact Integrated Composer with Inside Send Button */}
        <form onSubmit={handleSubmit} className="kd-chat-composer">
          <textarea
            aria-label="Ask a question"
            className="kd-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder="Ask about required documents or eligibility..."
            rows={2}
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            className="kd-chat-send-icon-btn"
            aria-label="Send"
            title="Send"
          >
            <PaperPlaneRight size={16} weight="bold" />
          </button>
        </form>
      </div>
    </Drawer>
  );
}
