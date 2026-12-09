"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Search,
  Phone,
  Loader2,
  Ban,
  CheckCircle,
  Plus,
  User,
  Tag,
  Trash2,
  AlertTriangle,
  X,
} from "lucide-react";
import {
  getAdminUsers,
  updateUserStatus,
  updateUserCertife,
  deleteAdminUser,
  AdminUser,
  getSessionRole,
} from "@/lib/api";
import { isSouAdminRole } from "@/lib/admin-access";
import ExpandableValue from "@/components/ExpandableValue";
import { getMediaUrl } from "@/lib/media-url";

const ACTION_TONES = {
  amber: "border-amber-200 bg-amber-50 text-amber-600 hover:border-amber-500 hover:bg-amber-500 hover:text-white focus-visible:ring-amber-400",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-600 hover:border-emerald-500 hover:bg-emerald-500 hover:text-white focus-visible:ring-emerald-400",
  red: "border-red-200 bg-red-50 text-red-600 hover:border-red-600 hover:bg-red-600 hover:text-white focus-visible:ring-red-400",
} as const;

function ActionIconButton({
  label,
  tone,
  onClick,
  disabled,
  children,
}: {
  label: string;
  tone: keyof typeof ACTION_TONES;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-inherit ${ACTION_TONES[tone]}`}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100"
      >
        {label}
      </span>
    </div>
  );
}

export default function UsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);
  const [updatingCertife, setUpdatingCertife] = useState<string | null>(null);
  const [canMutateUsers, setCanMutateUsers] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [userToDelete, setUserToDelete] = useState<AdminUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    void getSessionRole().then((session) => {
      if (isSouAdminRole(session?.role)) {
        router.replace("/dashboard");
        return;
      }
      setAllowed(true);
      setCanMutateUsers(Boolean(session));
    });
  }, [router]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  useEffect(() => {
    if (!allowed) return;
    const loadUsers = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await getAdminUsers({
          search: searchQuery || undefined,
          page: currentPage,
          limit: 100,
          sortBy: "createdAt",
          sortOrder: "desc",
        });

        if (result.success && result.data) {
          setUsers(result.data.users);
        } else {
          setError(result.message || "Erreur lors du chargement des utilisateurs");
        }
      } catch (err) {
        console.error("Load users error:", err);
        setError("Une erreur est survenue lors du chargement des données");
      } finally {
        setIsLoading(false);
      }
    };

    const timeoutId = setTimeout(() => {
      loadUsers();
    }, searchQuery ? 500 : 0);

    return () => clearTimeout(timeoutId);
  }, [allowed, searchQuery, currentPage]);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  };

  const handleToggleStatus = async (userId: string, currentStatus: boolean) => {
    if (updatingStatus === userId) return;

    const newStatus = !currentStatus;
    setUpdatingStatus(userId);

    try {
      const result = await updateUserStatus(userId, newStatus);
      if (result.success) {
        setUsers((prevUsers) =>
          prevUsers.map((user) => (user.id === userId ? { ...user, status: newStatus } : user))
        );
      } else {
        alert(result.message || "Erreur lors de la mise à jour du statut");
      }
    } catch (err) {
      console.error("Update status error:", err);
      alert("Une erreur est survenue lors de la mise à jour du statut");
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handleToggleCertife = async (userId: string, currentCertife: boolean) => {
    if (updatingCertife === userId) return;
    const newCertife = !currentCertife;
    setUpdatingCertife(userId);
    try {
      const result = await updateUserCertife(userId, newCertife);
      if (result.success) {
        setUsers((prevUsers) =>
          prevUsers.map((user) => (user.id === userId ? { ...user, certife: newCertife } : user))
        );
      } else {
        alert(result.message || "Erreur lors de la mise a jour du certife");
      }
    } catch (err) {
      console.error("Update certife error:", err);
      alert("Une erreur est survenue lors de la mise a jour du certife");
    } finally {
      setUpdatingCertife(null);
    }
  };

  const openDeleteModal = (user: AdminUser) => {
    setDeleteError(null);
    setUserToDelete(user);
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setUserToDelete(null);
    setDeleteError(null);
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteAdminUser(userToDelete.id);
      if (result.success) {
        setUsers((prev) => prev.filter((u) => u.id !== userToDelete.id));
        setUserToDelete(null);
      } else {
        setDeleteError(result.message || "Erreur lors de la suppression");
      }
    } catch {
      setDeleteError("Une erreur est survenue lors de la suppression");
    } finally {
      setIsDeleting(false);
    }
  };

  const renderListingQuota = (user: AdminUser) => {
    const quota = user.listingQuota;
    if (!quota) return <span className="text-sm text-gray-400">—</span>;

    if (!quota.hasActiveSubscription) {
      return (
        <div className="text-sm">
          <div className="text-gray-900">{quota.used} publiée(s)</div>
          <div className="text-xs font-medium text-red-600">Sans abonnement actif</div>
        </div>
      );
    }

    if (quota.max === null) {
      return (
        <div className="text-sm">
          <div className="text-gray-900">{quota.used} publiée(s)</div>
          <div className="text-xs text-amber-600">Limite non définie</div>
        </div>
      );
    }

    const remaining = quota.remaining ?? 0;
    const percent = quota.max > 0 ? Math.min(100, Math.round((quota.used / quota.max) * 100)) : 100;
    const tone =
      remaining === 0 ? "red" : quota.max > 0 && remaining / quota.max <= 0.2 ? "amber" : "emerald";
    const toneText = { red: "text-red-600", amber: "text-amber-600", emerald: "text-emerald-600" }[tone];
    const toneBar = { red: "bg-red-500", amber: "bg-amber-500", emerald: "bg-emerald-500" }[tone];

    return (
      <div className="text-sm min-w-[120px]">
        <div className="font-semibold text-gray-900">
          {quota.used} / {quota.max}
        </div>
        <div className="mt-1 h-1.5 w-full rounded-full bg-gray-100">
          <div className={`h-1.5 rounded-full ${toneBar}`} style={{ width: `${percent}%` }} />
        </div>
        <div className={`mt-1 text-xs font-medium ${toneText}`}>
          Reste {remaining}
          {quota.used > quota.max ? ` (dépassé de ${quota.used - quota.max})` : ""}
        </div>
      </div>
    );
  };

  const renderActionButtons = (user: AdminUser) => {
    if (!canMutateUsers) {
      return <span className="block text-center text-xs text-gray-400">Lecture seule</span>;
    }

    const statusLabel = user.status ? "Bloquer le compte" : "Débloquer le compte";

    return (
      <div className="flex items-center justify-center gap-2">
        <ActionIconButton
          label={statusLabel}
          onClick={() => handleToggleStatus(user.id, user.status)}
          disabled={updatingStatus === user.id || isDeleting}
          tone={user.status ? "amber" : "emerald"}
        >
          {updatingStatus === user.id ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : user.status ? (
            <Ban className="w-4 h-4" />
          ) : (
            <CheckCircle className="w-4 h-4" />
          )}
        </ActionIconButton>
        <ActionIconButton
          label="Supprimer définitivement"
          onClick={() => openDeleteModal(user)}
          disabled={isDeleting}
          tone="red"
        >
          <Trash2 className="w-4 h-4" />
        </ActionIconButton>
      </div>
    );
  };

  const renderUserCard = (user: AdminUser) => {
    const isSupplier = user.role === "supplier";
    const avatarUrl = user.profileImage ? getMediaUrl(user.profileImage) : null;
    return (
      <div key={user.id} className="p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div
            className={`flex-shrink-0 h-10 w-10 overflow-hidden rounded-full flex items-center justify-center text-white font-semibold bg-gradient-to-br ${
              isSupplier ? "from-blue-600 to-cyan-600" : "from-blue-500 to-cyan-600"
            }`}
          >
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              user.firstName.charAt(0)
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <ExpandableValue
              value={user.name}
              title="Nom"
              maxLength={28}
              className="w-full"
              valueClassName="text-sm font-semibold text-gray-900"
            />
            {user.email ? (
              <ExpandableValue
                value={user.email}
                title="Email"
                maxLength={28}
                className="w-full"
                valueClassName="text-xs text-gray-500"
              />
            ) : null}
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-600 min-w-0">
              <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <ExpandableValue
                value={user.phone || "—"}
                title="Téléphone"
                maxLength={18}
                className="min-w-0"
                valueClassName="text-xs text-gray-600"
              />
            </div>
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 text-xs font-semibold rounded-full ${
              user.status ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
            }`}
          >
            {user.status ? "Actif" : "Bloqué"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-gray-50 px-3 py-2">
            <p className="text-gray-500">Commandes</p>
            <p className="font-semibold text-gray-900">{user.ordersCount}</p>
          </div>
          <div className="rounded-lg bg-gray-50 px-3 py-2">
            <p className="text-gray-500">Inscription</p>
            <p className="font-semibold text-gray-900">{formatDate(user.createdAt)}</p>
          </div>
        </div>

        {isSupplier ? (
          <div className="space-y-2">
            <div className="rounded-lg bg-gray-50 px-3 py-2">
              <p className="mb-1 text-xs text-gray-500">Annonces</p>
              {renderListingQuota(user)}
            </div>
            {canMutateUsers ? (
              <button
                onClick={() => handleToggleCertife(user.id, !!user.certife)}
                disabled={updatingCertife === user.id}
                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${
                  user.certife
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-gray-200 bg-white text-gray-700"
                }`}
              >
                {updatingCertife === user.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle className="w-4 h-4" />
                )}
                {user.certife ? "Certifie" : "Non certifie"}
              </button>
            ) : (
              <p className="text-xs text-gray-600">{user.certife ? "Certifie" : "Non certifie"}</p>
            )}
          </div>
        ) : null}

        <div className="flex justify-end">{renderActionButtons(user)}</div>
      </div>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-700">
            Administration laboratoire
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            Labs & fournisseurs
          </h2>
          <p className="text-slate-500 text-sm mt-0.5">
            Comptes laboratoire et fournisseurs du marketplace
          </p>
        </div>
        <button className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shrink-0">
          <Plus className="w-4 h-4" />
          <span className="text-sm font-semibold">Nouvel utilisateur</span>
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-3 sm:p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400 w-5 h-5" />
          <input
            type="text"
            placeholder="Rechercher un labo ou fournisseur..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none text-sm"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 bg-white rounded-xl shadow-lg border border-gray-100">
          <Loader2 className="w-8 h-8 animate-spin text-blue-700" />
          <span className="ml-3 text-slate-600">Chargement des utilisateurs...</span>
        </div>
      ) : error ? (
        <div className="p-10 text-center bg-white rounded-xl shadow-sm border border-slate-200">
          <p className="text-rose-600 mb-4">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors"
          >
            Réessayer
          </button>
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-5">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-blue-50 to-cyan-50 px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                <User className="w-5 h-5 text-blue-700" />
                Laboratoires ({users.filter((u) => u.role === "client").length})
              </h3>
            </div>
            {users.filter((u) => u.role === "client").length === 0 ? (
              <div className="p-12 text-center">
                <User className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-500">Aucun client trouvé</p>
              </div>
            ) : (
              <>
              <div className="md:hidden divide-y divide-gray-100">
                {users.filter((u) => u.role === "client").map(renderUserCard)}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Utilisateur
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Contact
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Statut
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Certifie
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Commandes
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Date d&apos;inscription
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {users
                      .filter((u) => u.role === "client")
                      .map((user) => (
                        <tr key={user.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <div className="flex items-center min-w-0">
                              <div className="flex-shrink-0 h-9 w-9 overflow-hidden bg-gradient-to-br from-blue-500 to-cyan-600 rounded-full flex items-center justify-center text-white font-semibold text-sm">
                                {user.profileImage ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={getMediaUrl(user.profileImage) || ""}
                                    alt=""
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  user.firstName.charAt(0)
                                )}
                              </div>
                              <div className="ml-3 min-w-0">
                                <div className="text-sm font-medium text-slate-900 truncate max-w-[12rem]">
                                  {user.name}
                                </div>
                                <div className="text-xs text-slate-500 truncate max-w-[12rem]">
                                  {user.email}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <div className="text-sm text-slate-900 flex items-center gap-2">
                              <Phone className="w-4 h-4 text-slate-400" />
                              {user.phone}
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                user.status
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {user.status ? "Actif" : "Bloqué"}
                            </span>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm text-slate-500">
                            -
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm text-slate-900">
                            {user.ordersCount}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm text-slate-500">
                            {formatDate(user.createdAt)}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm font-medium">
                            {renderActionButtons(user)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-slate-50 to-blue-50/50 px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                <Tag className="w-5 h-5 text-blue-700" />
                Fournisseurs ({users.filter((u) => u.role === "supplier").length})
              </h3>
            </div>
            {users.filter((u) => u.role === "supplier").length === 0 ? (
              <div className="p-12 text-center">
                <Tag className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-500">Aucun fournisseur trouvé</p>
              </div>
            ) : (
              <>
              <div className="md:hidden divide-y divide-gray-100">
                {users.filter((u) => u.role === "supplier").map(renderUserCard)}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Utilisateur
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Contact
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Statut
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Certifie
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Commandes
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Annonces
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Date d&apos;inscription
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-100">
                    {users
                      .filter((u) => u.role === "supplier")
                      .map((user) => (
                        <tr key={user.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <div className="flex items-center min-w-0">
                              <div className="flex-shrink-0 h-9 w-9 overflow-hidden bg-gradient-to-br from-blue-600 to-cyan-600 rounded-full flex items-center justify-center text-white font-semibold text-sm">
                                {user.profileImage ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={getMediaUrl(user.profileImage) || ""}
                                    alt=""
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  user.firstName.charAt(0)
                                )}
                              </div>
                              <div className="ml-3 min-w-0">
                                <div className="text-sm font-medium text-slate-900 truncate max-w-[12rem]">
                                  {user.name}
                                </div>
                                {user.email ? (
                                  <div className="text-xs text-slate-500 truncate max-w-[12rem]">
                                    {user.email}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <div className="text-sm text-slate-900 flex items-center gap-2">
                              <Phone className="w-4 h-4 text-slate-400" />
                              {user.phone || "—"}
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                user.status
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {user.status ? "Actif" : "Bloqué"}
                            </span>
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            {canMutateUsers ? (
                              <button
                                onClick={() => handleToggleCertife(user.id, !!user.certife)}
                                disabled={updatingCertife === user.id}
                                className={`p-2 rounded-lg transition-all inline-flex items-center gap-1 ${
                                  user.certife
                                    ? "text-emerald-600 hover:text-emerald-900 hover:bg-emerald-50"
                                    : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                                title={user.certife ? "Retirer certifie" : "Marquer certifie"}
                              >
                                {updatingCertife === user.id ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <CheckCircle className="w-4 h-4" />
                                )}
                                <span>{user.certife ? "Certifie" : "Non certifie"}</span>
                              </button>
                            ) : (
                              <span className="text-sm text-gray-600">
                                {user.certife ? "Certifie" : "Non certifie"}
                              </span>
                            )}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm text-slate-900">
                            {user.ordersCount}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap">
                            {renderListingQuota(user)}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm text-slate-500">
                            {formatDate(user.createdAt)}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap text-sm font-medium">
                            {renderActionButtons(user)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {mounted &&
        userToDelete &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-user-title"
              className="relative z-[10000] w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-gray-100 overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 bg-red-50">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 id="delete-user-title" className="text-lg font-bold text-gray-900">
                      Confirmer la suppression
                    </h3>
                    <p className="text-sm text-gray-600 mt-0.5">
                      {userToDelete.role === "supplier" ? "Fournisseur" : "Client"} :{" "}
                      <span className="font-semibold text-gray-900">{userToDelete.name}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  className="rounded-lg p-1.5 text-gray-500 hover:bg-white/80 hover:text-gray-800 disabled:opacity-50"
                  aria-label="Fermer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-3 text-sm text-gray-700">
                {userToDelete.role === "supplier" ? (
                  <>
                    <p>
                      Vous êtes sur le point de <strong>supprimer définitivement</strong> ce
                      fournisseur.
                    </p>
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                      Tous les <strong>produits</strong> liés à cet fournisseur (ainsi que ses
                      machines et services) et <strong>tous ses abonnements</strong> seront
                      également <strong>supprimés</strong>. Cette action est irréversible.
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      Vous êtes sur le point de <strong>supprimer définitivement</strong> ce
                      client.
                    </p>
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                      Son compte, <strong>tous ses abonnements</strong> et ses données
                      d&apos;accès seront effacés. Cette action est irréversible.
                    </p>
                  </>
                )}
                {deleteError && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                    {deleteError}
                  </p>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-5 py-4 border-t border-gray-100 bg-gray-50">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  className="px-4 py-2.5 rounded-xl border border-gray-300 bg-white text-gray-700 font-medium hover:bg-gray-100 disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void confirmDeleteUser()}
                  disabled={isDeleting}
                  className="px-4 py-2.5 rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700 inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Suppression…
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4" />
                      Oui, supprimer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
