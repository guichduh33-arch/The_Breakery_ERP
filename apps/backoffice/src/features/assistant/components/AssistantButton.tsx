// apps/backoffice/src/features/assistant/components/AssistantButton.tsx
//
// ADR-071 — le bouton « Help » de la barre du haut, pour tout employé connecté.
// Il porte la conversation (`useAssistantChat`) : le panneau peut se fermer et
// se rouvrir sans la perdre. Même dessin que le bouton Search voisin.

import { useState, type JSX } from 'react';
import { LifeBuoy } from 'lucide-react';
import { Sheet, SheetTrigger } from '@breakery/ui';
import { useAuthStore } from '@/stores/authStore.js';
import { useAssistantChat } from '../useAssistantChat.js';
import { AssistantPanel } from './AssistantPanel.js';

export function AssistantButton(): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const chat = useAssistantChat();
  const signedIn = useAuthStore((s) => s.user !== null);
  if (!signedIn) return null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="flex h-[30px] items-center gap-2 rounded-sm border border-ink-fg-sub px-2.5 text-ink-fg-sub transition-colors hover:text-ink-fg-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-gold"
          aria-label="Help — ask the assistant"
        >
          <LifeBuoy className="h-[14px] w-[14px]" aria-hidden />
          <span className="hidden text-sm lg:inline">Help</span>
        </button>
      </SheetTrigger>
      {/* Le contenu du Sheet n'est monté qu'ouvert (Radix) ; la conversation, elle, reste. */}
      <AssistantPanel chat={chat} />

    </Sheet>
  );
}
