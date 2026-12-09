"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Users,
  Plus,
  Loader2,
  AlertCircle,
  CheckCircle,
  Eye,
  EyeOff,
  UserCheck,
  UserX,
} from "lucide-react";
import {
  createSupplierSouAdmin,
  listSupplierSouAdmins,
  updateSupplierSouAdminStatus,
  type SupplierSouAdmin,
} from "@/lib/api";
import { validateStrongPassword } from "@/lib/password-validation";

const emptyForm = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  phone: "",
  address: "",
};

export default function SupplierSouAdminsSection() {
  const [souAdmins, setSouAdmins] = useState<SupplierSouAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await listSupplierSouAdmins();
    if (result.success && result.data) {
      setSouAdmins(result.data.souAdmins || []);
    } else {
      setError(result.message || "Impossible de charger les sous-admins");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const passwordError = validateStrongPassword(form.password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setSaving(true);
    const result = await createSupplierSouAdmin({
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      email: form.email.trim(),
      password: form.password,
      phone: form.phone.trim(),
      address: form.address.trim(),
    });
    setSaving(false);

    if (!result.success) {
      setError(result.message || "Création impossible");
      return;
    }

    setSuccess(result.message || "Sous-admin créé");
    setForm(emptyForm);
    setShowForm(false);
    if (result.data?.souAdmin) {
      setSouAdmins((prev) => [result.data!.souAdmin, ...prev]);
    } else {
      await load();
    }
    setTimeout(() => setSuccess(null), 4000);
  };

  const handleToggleStatus = async (row: SupplierSouAdmin) => {
    setTogglingId(row.id);
    setError(null);
    const result = await updateSupplierSouAdminStatus(row.id, !row.status);
    setTogglingId(null);
    if (!result.success || !result.data?.souAdmin) {
      setError(result.message || "Mise à jour impossible");
      return;
    }
    setSouAdmins((prev) =>
      prev.map((s) => (s.id === row.id ? result.data!.souAdmin : s))
    );
  };

  return (
    <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-6 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-green-600" />
            Sous-admins fournisseur
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            Créez des comptes assistants (sou-admin-supplier) pour gérer le catalogue. Compte activé
            automatiquement — ils confirment leur email par OTP puis accèdent au tableau de bord
            (sans documents ni abonnement).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowForm((v) => !v);
            setError(null);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-green-700 to-emerald-800 text-white font-semibold hover:from-green-800 hover:to-emerald-900 transition-all shadow-md"
        >
          <Plus className="w-5 h-5" />
          {showForm ? "Fermer" : "Ajouter"}
        </button>
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="mb-8 grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 sm:p-5 rounded-xl border border-gray-200 bg-gray-50"
        >
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Prénom</label>
            <input
              name="firstName"
              value={form.firstName}
              onChange={handleChange}
              required
              minLength={2}
              className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Nom</label>
            <input
              name="lastName"
              value={form.lastName}
              onChange={handleChange}
              required
              minLength={2}
              className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Email</label>
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              required
              className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Téléphone</label>
            <input
              name="phone"
              value={form.phone}
              onChange={handleChange}
              required
              className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-semibold text-gray-700 mb-2">Adresse</label>
            <input
              name="address"
              value={form.address}
              onChange={handleChange}
              required
              minLength={5}
              className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-semibold text-gray-700 mb-2">Mot de passe</label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                value={form.password}
                onChange={handleChange}
                required
                minLength={8}
                className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-green-700 to-emerald-800 text-white font-semibold disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
              Créer le sous-admin
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-10 text-center text-gray-500">
          <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-green-600" />
          Chargement…
        </div>
      ) : souAdmins.length === 0 ? (
        <div className="py-10 text-center text-gray-500 border border-dashed border-gray-200 rounded-xl">
          <Users className="w-10 h-10 mx-auto mb-3 text-gray-300" />
          <p className="font-medium">Aucun sous-admin</p>
          <p className="text-sm mt-1">Ajoutez un assistant pour l’aider à gérer votre magasin.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Nom</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Email</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Téléphone</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Email confirmé</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Statut</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {souAdmins.map((row) => (
                <tr key={row.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {row.firstName} {row.lastName}
                  </td>
                  <td className="px-4 py-3 text-gray-700">{row.email}</td>
                  <td className="px-4 py-3 text-gray-700">{row.phone}</td>
                  <td className="px-4 py-3">
                    {row.email_confirme ? (
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                        Oui
                      </span>
                    ) : (
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                        En attente OTP
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.status ? (
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                        Actif
                      </span>
                    ) : (
                      <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800">
                        Désactivé
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={togglingId === row.id}
                      onClick={() => void handleToggleStatus(row)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                        row.status
                          ? "border-red-200 text-red-700 hover:bg-red-50"
                          : "border-green-200 text-green-700 hover:bg-green-50"
                      }`}
                    >
                      {togglingId === row.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : row.status ? (
                        <UserX className="w-3.5 h-3.5" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5" />
                      )}
                      {row.status ? "Désactiver" : "Activer"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
