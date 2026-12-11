"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircleQuestion } from "lucide-react";
import {
  checkAuthSession,
  getOrCreateConversation,
  getSessionRole,
  sendChatMessage,
} from "@/lib/api";
import {
  buildMachinePriceInquiryMessage,
  type MachinePriceInquiryDetails,
} from "@/lib/machine-price-inquiry";

type Props = {
  supplierId?: string | null;
  machineId: string;
  machine: MachinePriceInquiryDetails;
  className?: string;
  label?: string;
  compact?: boolean;
  onNeedLogin?: () => void;
};

/**
 * Lab button: open chat with the machine's supplier and send a polite
 * price / details inquiry automatically.
 */
export default function AskMachinePriceButton({
  supplierId,
  machineId,
  machine,
  className,
  label = "Demander un devis",
  compact = false,
  onNeedLogin,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    if (!supplierId || loading) return;

    const authed = await checkAuthSession();
    const session = authed ? await getSessionRole() : null;
    if (!session || session.role !== "client") {
      onNeedLogin?.();
      if (!onNeedLogin) {
        router.push("/login");
      }
      return;
    }

    setLoading(true);
    try {
      const convo = await getOrCreateConversation({
        supplierId,
        productId: machineId,
      });
      if (!convo.success || !convo.data?.conversation?.id) {
        alert(convo.message || "Impossible d'ouvrir la conversation");
        return;
      }

      const conversationId = convo.data.conversation.id;
      const text = buildMachinePriceInquiryMessage(machine);
      const sent = await sendChatMessage(conversationId, {
        text,
        clientMessageId: `machine-price-${machineId}-${Date.now()}`,
      });
      if (!sent.success) {
        alert(
          sent.message ||
            "Conversation ouverte, mais le message n'a pas pu être envoyé."
        );
        router.push(`/messages?c=${conversationId}`);
        return;
      }

      router.push(`/messages?c=${conversationId}`);
    } catch {
      alert("Une erreur est survenue");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={loading || !supplierId}
      title="Demander un devis au fournisseur"
      className={
        className ||
        (compact
          ? "inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-600 bg-white px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60"
          : "inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 sm:w-auto")
      }
    >
      {loading ? (
        <Loader2 className={compact ? "h-3.5 w-3.5 animate-spin" : "h-4 w-4 animate-spin"} />
      ) : (
        <MessageCircleQuestion
          className={compact ? "h-3.5 w-3.5" : "h-4 w-4"}
        />
      )}
      <span>{loading ? "Envoi…" : label}</span>
    </button>
  );
}
