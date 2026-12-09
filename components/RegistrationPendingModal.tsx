"use client";

import { performLogout } from "@/lib/perform-logout";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle, Home, LogOut } from "lucide-react";

interface RegistrationPendingModalProps {
  open: boolean;
  title?: string;
  documentLabel?: string;
  selectedPlanName?: string;
  /** False for accounts activated by the admin without a subscription (labs). */
  withSubscription?: boolean;
  /** Free plan: nothing to pay, only the admin confirmation is pending. */
  freePlan?: boolean;
  /** User already has an open request — do not imply a new submission. */
  alreadyPending?: boolean;
  onClose?: () => void;
}

export default function RegistrationPendingModal({
  open,
  title = "Inscription enregistrée !",
  documentLabel = "documents",
  selectedPlanName,
  withSubscription = true,
  freePlan = false,
  alreadyPending = false,
  onClose,
}: RegistrationPendingModalProps) {
  const router = useRouter();

  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [open]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 transition-opacity animate-fade-in"
        onClick={onClose}
      />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto transform transition-all animate-fade-in-up border border-gray-200">
          <div className="p-5 sm:p-6 border-b border-gray-200">
            <div className="flex items-center gap-3">
              <div className="p-2.5 sm:p-3 bg-green-100 rounded-xl shrink-0">
                <CheckCircle className="w-7 h-7 sm:w-8 sm:h-8 text-green-600" />
              </div>
              <h3 className="text-xl sm:text-2xl font-bold text-gray-900">{title}</h3>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            {alreadyPending ? (
              <>
                <p className="text-gray-700 mb-2 leading-relaxed">
                  Votre demande est déjà en cours de traitement.
                </p>
                {selectedPlanName && (
                  <p className="text-gray-700 mb-2 leading-relaxed">
                    Plan demandé : <strong>{selectedPlanName}</strong>
                    {freePlan ? " (gratuit)." : "."}
                  </p>
                )}
                <p className="text-gray-700 mb-6 leading-relaxed">
                  Vous avez déjà envoyé une demande à l&apos;administrateur.{" "}
                  <strong>Vous ne pouvez pas en envoyer une autre</strong> tant
                  qu&apos;elle n&apos;a pas été traitée.
                </p>
              </>
            ) : (
              <>
                <p className="text-gray-700 mb-2 leading-relaxed">
                  Vos {documentLabel} ont été enregistrés avec succès.
                </p>
                {selectedPlanName && (
                  <p className="text-gray-700 mb-2 leading-relaxed">
                    Plan choisi : <strong>{selectedPlanName}</strong> —{" "}
                    {freePlan ? "gratuit." : "paiement en main propre."}
                  </p>
                )}
                <p className="text-gray-700 mb-6 leading-relaxed">
                  Vous devez maintenant attendre la dernière étape :{" "}
                  <strong>
                    {withSubscription && !freePlan
                      ? "la confirmation de votre compte et le règlement de votre abonnement par l'administrateur"
                      : "la confirmation de votre compte par l'administrateur"}
                  </strong>
                  .
                </p>
              </>
            )}
            <p className="text-sm text-gray-500 mb-6">
              Vous recevrez une notification une fois que votre compte sera approuvé.
            </p>

            <div className="flex flex-col gap-3">
              <button
                onClick={() => {
                  void performLogout(router, { redirectTo: "/home" });
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-xl font-semibold hover:from-blue-700 hover:to-cyan-700 transition-all duration-200 transform hover:scale-105 shadow-lg hover:shadow-xl"
              >
                <Home className="w-5 h-5" />
                <span>Retour à l&apos;accueil</span>
              </button>
              <button
                onClick={() => {
                  void performLogout(router);
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-all duration-200"
              >
                <LogOut className="w-5 h-5" />
                <span>Se déconnecter</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
