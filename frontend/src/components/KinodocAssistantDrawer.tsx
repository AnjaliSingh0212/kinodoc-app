import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer } from '@astryxdesign/core/Drawer';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { ArrowRight, ArrowSquareOut, PaperPlaneRight } from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../api/client';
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
    void apiRequest<AssistantSessionSummary[]>('/assistant/sessions')
      .then((sessions) => {
        if (sessions.length > 0) {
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
        }
      })
      .catch(() => {});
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

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="Kinodoc Assistant"
      side="end"
      width={460}
    >
      <VStack gap={4} padding={2}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <VStack gap={0.5}>
            <Heading level={4}>Kinodoc Assistant</Heading>
            <Text type="supporting" color="secondary">
              Source-backed guidance only. Not an official decision.
            </Text>
          </VStack>
          <Button
            label="Close"
            size="sm"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          />
        </HStack>

        <HStack gap={2} align="end" justify="between">
          <Selector
            label="Language"
            size="sm"
            value={language}
            onChange={(v) => setLanguage((v as 'en' | 'hi' | 'mr') || 'en')}
            options={[
              { value: 'en', label: 'English' },
              { value: 'hi', label: 'Hindi' },
              { value: 'mr', label: 'Marathi' },
            ]}
          />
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

        {messages.length === 0 ? (
          <Card padding={4} variant="muted">
            <VStack gap={3}>
              <Text weight="medium">Ask about schemes, documents, or your application:</Text>
              <Button
                label="What documents are needed for Income Certificate?"
                size="sm"
                variant="secondary"
                onClick={() =>
                  void sendQuestion('What documents are needed for Income Certificate?')
                }
              />
              <Button
                label="Am I eligible for Domicile Certificate?"
                size="sm"
                variant="secondary"
                onClick={() => void sendQuestion('Am I eligible for Domicile Certificate?')}
              />
            </VStack>
          </Card>
        ) : (
          <VStack gap={3}>
            {messages.map((m, idx) => (
              <Card
                key={idx}
                padding={4}
                variant={m.role === 'user' ? 'muted' : 'default'}
              >
                <VStack gap={2}>
                  <Badge
                    label={m.role === 'user' ? 'You' : 'Kinodoc Assistant'}
                    variant={m.role === 'user' ? 'neutral' : 'info'}
                  />
                  <Text style={{ whiteSpace: 'pre-wrap' }}>{m.content}</Text>
                  {m.cannotVerify ? (
                    <Banner status="warning" title={m.cannotVerify} collapsible={false} />
                  ) : null}
                  {m.actions && m.actions.length > 0 ? (
                    <HStack gap={2} wrap="wrap">
                      {m.actions.map((chip, aIdx) => (
                        <Button
                          key={`${chip.route}-${aIdx}`}
                          label={chip.label}
                          size="sm"
                          variant={chip.kind === 'apply' ? 'primary' : 'secondary'}
                          icon={<ArrowRight size={14} />}
                          onClick={() => {
                            onOpenChange(false);
                            navigate(chip.route);
                          }}
                        />
                      ))}
                    </HStack>
                  ) : null}
                  {m.citations && m.citations.length > 0 ? (
                    <HStack gap={2} wrap="wrap">
                      {m.citations.map((c, cIdx) =>
                        c.url ? (
                          <Button
                            key={cIdx}
                            label={c.title}
                            size="sm"
                            variant="ghost"
                            icon={<ArrowSquareOut size={14} />}
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        ) : (
                          <Badge key={cIdx} label={c.title} variant="neutral" />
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
              </Card>
            ))}
          </VStack>
        )}

        {error ? <Banner status="error" title={error} collapsible={false} /> : null}

        <form onSubmit={handleSubmit}>
          <VStack gap={2}>
            <TextArea
              label="Ask a question"
              value={input}
              onChange={setInput}
              placeholder="Ask about required documents, income thresholds, or status..."
              rows={2}
            />
            <Button
              label={isSending ? 'Thinking...' : 'Send message'}
              variant="primary"
              icon={<PaperPlaneRight size={16} />}
              isLoading={isSending}
              isDisabled={!input.trim()}
              onClick={() => void sendQuestion()}
            />
          </VStack>
        </form>
      </VStack>
    </Drawer>
  );
}
