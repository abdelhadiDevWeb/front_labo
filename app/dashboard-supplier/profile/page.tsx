"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  User,
  Mail,
  Phone,
  MapPin,
  Save,
  Camera,
  Lock,
  Eye,
  EyeOff,
  CheckCircle,
  AlertCircle,
  Loader2,
  Upload,
  X,
  CreditCard,
  FileText,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getProfile, ClientData, apiFetch, checkAuthSession } from "@/lib/api";
import { validateStrongPassword } from "@/lib/password-validation";
import { getApiUrl } from "@/lib/api-config";
import { getMediaUrl } from "@/lib/media-url";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import SupplierWilayaSelector from "@/components/SupplierWilayaSelector";
import SupplierDeliveryEditor from "@/components/SupplierDeliveryEditor";
import SupplierSouAdminsSection from "@/components/supplier/SupplierSouAdminsSection";
import { isFullSupplierRole } from "@/lib/user-roles";

interface ProfileFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  rip_post: string;
  rip_bank: string;
  methode_payment: string[];
  coversAllWilayas: boolean;
  wilayas: string[];
  deliveryNoteAll: string;
  usesFacturation: boolean;
}

type ProfileSectionId = "photo" | "infos" | "sou-admins" | "password";

interface PasswordFormData {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export default function SupplierProfilePage() {
  const router = useRouter();
  const [userData, setUserData] = useState<ClientData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isSavingFacturation, setIsSavingFacturation] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [activeSection, setActiveSection] = useState<ProfileSectionId>("photo");

  const [profileForm, setProfileForm] = useState<ProfileFormData>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    address: "",
    rip_post: "",
    rip_bank: "",
    methode_payment: [],
    coversAllWilayas: false,
    wilayas: [],
    deliveryNoteAll: "",
    usesFacturation: false,
  });
  

  const [passwordForm, setPasswordForm] = useState<PasswordFormData>({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  useEffect(() => {
    const loadUserData = async () => {
      try {
        setIsLoading(true);
        const ok = await checkAuthSession();
        if (!ok) {
          router.push("/login");
          return;
        }

        const result = await getProfile();
        if (result.success && result.data) {
          setUserData(result.data);
          setProfileForm({
            firstName: result.data.firstName || "",
            lastName: result.data.lastName || "",
            email: result.data.email || "",
            phone: result.data.phone || "",
            address: result.data.address || "",
            rip_post: result.data.rip_post || "",
            rip_bank: result.data.rip_bank || "",
            methode_payment: result.data.methode_payment || [],
            coversAllWilayas: !!result.data.coversAllWilayas,
            wilayas: result.data.wilayas || [],
            deliveryNoteAll: result.data.deliveryNoteAll || "",
            usesFacturation: !!result.data.usesFacturation,
          });
        }

        // Load profile image
        await loadProfileImage();
      } catch (err) {
        // Silent error handling
      } finally {
        setIsLoading(false);
      }
    };

    loadUserData();
  }, [router ]);

  // Listen for profile image updates
  useEffect(() => {
    const handleProfileImageUpdate = () => {
      loadProfileImage();
    };

    window.addEventListener('profileImageUpdated', handleProfileImageUpdate);

    return () => {
      window.removeEventListener('profileImageUpdated', handleProfileImageUpdate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadProfileImage = async () => {
    try {
      const API_BASE_URL = getApiUrl();

      const response = await apiFetch(`${API_BASE_URL}/supplier/profile-image`);

      if (response.ok) {
        const result = await response.json();
        
        if (result.success && result.data && result.data.image) {
          let imagePath = result.data.image;
          
          // Remove leading slash if present
          if (imagePath.startsWith("/")) {
            imagePath = imagePath.slice(1);
          }
          
          // Normalize Windows paths (backslashes to forward slashes)
          imagePath = imagePath.replace(/\\/g, "/");
          
          const resolvedPath = imagePath.startsWith("uploads/")
            ? imagePath
            : `uploads/profile/${imagePath}`;
          const fullImageUrl = getMediaUrl(resolvedPath);
          setProfileImage(
            fullImageUrl
              ? `${fullImageUrl}${fullImageUrl.includes("?") ? "&" : "?"}t=${Date.now()}`
              : null
          );
        } else {
          setProfileImage(null);
        }
      } else if (response.status === 404) {
        // No profile image exists yet
        setProfileImage(null);
      } else {
        setProfileImage(null);
      }
    } catch (err) {
      setProfileImage(null);
    }
  };
  
  

  const handleProfileChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setProfileForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handlePaymentMethodChange = (method: string) => {
    setProfileForm((prev) => {
      const currentMethods = prev.methode_payment || [];
      if (currentMethods.includes(method)) {
        // Remove if already selected
        return {
          ...prev,
          methode_payment: currentMethods.filter((m) => m !== method),
        };
      } else {
        // Add if not selected
        return {
          ...prev,
          methode_payment: [...currentMethods, method],
        };
      }
    });
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleToggleFacturation = async () => {
    if (isSavingFacturation) return;
    const nextValue = !profileForm.usesFacturation;
    setProfileForm((prev) => ({ ...prev, usesFacturation: nextValue }));
    setIsSavingFacturation(true);
    setError(null);
    setSuccess(null);

    try {
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/supplier/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ usesFacturation: nextValue }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        setProfileForm((prev) => ({ ...prev, usesFacturation: !nextValue }));
        setError(result.message || "Erreur lors de la mise à jour de la facturation");
        return;
      }

      const saved = !!result.data?.usesFacturation;
      setProfileForm((prev) => ({ ...prev, usesFacturation: saved }));
      if (result.data) setUserData(result.data);
      window.dispatchEvent(new CustomEvent("profileUpdated"));
      setSuccess(saved ? "Facturation activée !" : "Facturation désactivée.");
      setTimeout(() => setSuccess(null), 3000);
    } catch {
      setProfileForm((prev) => ({ ...prev, usesFacturation: !nextValue }));
      setError("Une erreur est survenue. Veuillez réessayer.");
    } finally {
      setIsSavingFacturation(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    // Validate payment methods and required fields
    const hasByPost = profileForm.methode_payment.includes("by post");
    const hasBank = profileForm.methode_payment.includes("bank");

    if (hasByPost && !profileForm.rip_post.trim()) {
      setError("Vous devez renseigner votre RIP Post si vous acceptez les paiements par Poste.");
      return;
    }

    if (hasBank && !profileForm.rip_bank.trim()) {
      setError("Vous devez renseigner votre RIP Bank si vous acceptez les paiements par Banque.");
      return;
    }

    if (!profileForm.coversAllWilayas && profileForm.wilayas.length === 0) {
      setError("Sélectionnez au moins une wilaya ou activez « Toutes les wilayas ».");
      return;
    }

    setIsUpdating(true);

    try {
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/supplier/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(profileForm),
      });

      const result = await response.json();

      if (!response.ok) {
        // Display specific validation errors if available
        if (result.errors && Array.isArray(result.errors) && result.errors.length > 0) {
          setError(result.errors.join(". "));
        } else {
          setError(result.message || "Erreur lors de la mise à jour du profil");
        }
        setIsUpdating(false);
        return;
      }

      if (result.success) {
        setSuccess("Profil mis à jour avec succès !");
        setUserData(result.data);
        // Dispatch custom event to notify layout to refresh profile
        window.dispatchEvent(new CustomEvent("profileUpdated"));
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch (err) {
      setError("Une erreur est survenue. Veuillez réessayer.");
      // Silent error handling
    } finally {
      setIsUpdating(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError("Les mots de passe ne correspondent pas");
      return;
    }

    const passwordError = validateStrongPassword(passwordForm.newPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setIsUpdatingPassword(true);

    try {
      const API_BASE_URL = getApiUrl();
      const response = await apiFetch(`${API_BASE_URL}/supplier/password`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        // Display specific validation errors if available
        if (result.errors && Array.isArray(result.errors) && result.errors.length > 0) {
          setError(result.errors.join(". "));
        } else {
          setError(result.message || "Erreur lors de la mise à jour du mot de passe");
        }
        setIsUpdatingPassword(false);
        return;
      }

      if (result.success) {
        setSuccess("Mot de passe mis à jour avec succès !");
        setPasswordForm({
          currentPassword: "",
          newPassword: "",
          confirmPassword: "",
        });
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch (err) {
      setError("Une erreur est survenue. Veuillez réessayer.");
      // Silent error handling
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith("image/")) {
        setError("Seuls les fichiers image sont acceptés");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError("La taille de l'image ne doit pas dépasser 5MB");
        return;
      }
      setSelectedImage(file);
      setError(null);
    }
  };

  const handleImageUpload = async () => {
    if (!selectedImage) {
      setError("Veuillez sélectionner une image");
      return;
    }

    setError(null);
    setSuccess(null);
    setIsUploadingImage(true);

    try {
      const API_BASE_URL = getApiUrl();
      const formData = new FormData();
      formData.append("image", selectedImage);

      const response = await apiFetch(`${API_BASE_URL}/supplier/profile-image`, {
        method: "POST",
        body: formData,
      });

      const result = await response.json();

      if (!response.ok) {
        setError(result.message || "Erreur lors de l'upload de l'image");
        setIsUploadingImage(false);
        return;
      }

      if (result.success) {
        setSuccess("Image de profil mise à jour avec succès !");
        setSelectedImage(null);
        await loadProfileImage();
        
        // Trigger a custom event to notify the layout to refresh the profile image
        window.dispatchEvent(new CustomEvent('profileImageUpdated'));
        
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch (err) {
      setError("Une erreur est survenue. Veuillez réessayer.");
      // Silent error handling
    } finally {
      setIsUploadingImage(false);
    }
  };

  const showSouAdmins = isFullSupplierRole(userData?.role);

  const profileSections = useMemo(() => {
    const sections: { id: ProfileSectionId; label: string; icon: LucideIcon }[] = [
      { id: "photo", label: "Photo", icon: Camera },
      { id: "infos", label: "Informations", icon: User },
    ];
    if (showSouAdmins) {
      sections.push({ id: "sou-admins", label: "Sous-admins", icon: Users });
    }
    sections.push({ id: "password", label: "Mot de passe", icon: Lock });
    return sections;
  }, [showSouAdmins]);

  useEffect(() => {
    if (activeSection === "sou-admins" && !showSouAdmins) {
      setActiveSection("photo");
    }
  }, [activeSection, showSouAdmins]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-green-600 mx-auto mb-4" />
          <p className="text-gray-600">Chargement du profil...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl animate-fade-in">
      <div>
        <h2 className="text-3xl font-bold text-gray-900">Mon Profil</h2>
        <p className="text-gray-600 mt-1">Gérez vos informations personnelles</p>
      </div>

      {/* Section tabs — only the chosen section is shown below */}
      <nav aria-label="Sections du profil" className="-mx-1 px-1">
        <div className="flex flex-wrap gap-2">
          {profileSections.map(({ id, label, icon: Icon }) => {
            const isActive = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSection(id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold transition-all border ${
                  isActive
                    ? "bg-gradient-to-r from-green-700 to-emerald-800 text-white border-transparent shadow-md"
                    : "bg-white text-gray-700 border-gray-200 hover:border-green-300 hover:text-green-800"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Messages */}
      {success && (
        <div className="p-5 bg-gradient-to-r from-green-50 to-emerald-50 border-l-4 border-green-500 rounded-xl shadow-lg flex items-start gap-4">
          <div className="p-2 bg-green-100 rounded-lg">
            <CheckCircle className="w-6 h-6 text-green-600" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-green-900 mb-1">Succès !</p>
            <p className="text-sm text-green-700">{success}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-5 bg-gradient-to-r from-red-50 to-pink-50 border-l-4 border-red-500 rounded-xl shadow-lg flex items-start gap-4">
          <div className="p-2 bg-red-100 rounded-lg">
            <AlertCircle className="w-6 h-6 text-red-600" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-red-900 mb-1">Erreur</p>
            <p className="text-sm text-red-700">{error}</p>
          </div>
        </div>
      )}

      {/* Profile Image Section */}
      {activeSection === "photo" ? (
      <div className="bg-white rounded-2xl shadow-xl border border-gray-200 overflow-hidden">
        <div className="bg-gradient-to-r from-green-700 to-emerald-800 p-8 text-white">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative">
              {profileImage ? (
                <div className="w-32 h-32 rounded-full overflow-hidden border-4 border-white/30 shadow-xl">
                  <img 
                    src={profileImage} 
                    alt="Profile" 
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      // Silent error handling
                      setProfileImage(null);
                    }}
                  />
                </div>
              ) : (
                <div className="w-32 h-32 bg-white/20 rounded-full flex items-center justify-center border-4 border-white/30">
                  <User className="w-16 h-16 text-white" />
                </div>
              )}
              <label className="absolute bottom-0 right-0 p-3 bg-white rounded-full shadow-lg hover:bg-gray-100 transition-all cursor-pointer">
                <Camera className="w-5 h-5 text-green-600" />
                <input type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
              </label>
            </div>
            <div className="text-center sm:text-left flex-1">
              <h3 className="text-2xl font-bold mb-1">
                {userData?.firstName} {userData?.lastName}
              </h3>
              <p className="text-green-100">{userData?.email}</p>
              {selectedImage && (
                <div className="mt-4 flex items-center gap-3">
                  <span className="text-sm bg-white/20 px-3 py-1 rounded-full">
                    {selectedImage.name}
                  </span>
                  <button
                    onClick={handleImageUpload}
                    disabled={isUploadingImage}
                    className="px-4 py-2 bg-white text-green-600 rounded-lg font-semibold hover:bg-gray-100 transition-all disabled:opacity-50 flex items-center gap-2"
                  >
                    {isUploadingImage ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Upload...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>Uploader</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => setSelectedImage(null)}
                    className="p-2 text-white hover:bg-white/20 rounded-lg transition-all"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      ) : null}

      {/* Profile Information Form */}
      {activeSection === "infos" ? (
      <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-6 sm:p-8">
        <h3 className="text-xl font-bold text-gray-900 mb-6 flex items-center gap-2">
          <User className="w-6 h-6 text-green-600" />
          Informations personnelles
        </h3>
        <form onSubmit={handleProfileSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <User className="w-4 h-4 text-green-600" />
                Prénom
              </label>
              <input
                type="text"
                name="firstName"
                value={profileForm.firstName}
                onChange={handleProfileChange}
                required
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <User className="w-4 h-4 text-green-600" />
                Nom
              </label>
              <input
                type="text"
                name="lastName"
                value={profileForm.lastName}
                onChange={handleProfileChange}
                required
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <Mail className="w-4 h-4 text-green-600" />
                Email
              </label>
              <input
                type="email"
                name="email"
                value={profileForm.email}
                onChange={handleProfileChange}
                required
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <Phone className="w-4 h-4 text-green-600" />
                Téléphone
              </label>
              <input
                type="tel"
                name="phone"
                value={profileForm.phone}
                onChange={handleProfileChange}
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
              />
            </div>
            <div className="md:col-span-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <MapPin className="w-4 h-4 text-green-600" />
                Adresse
              </label>
              <textarea
                name="address"
                value={profileForm.address}
                onChange={handleProfileChange}
                rows={3}
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all resize-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <MapPin className="w-4 h-4 text-green-600" />
                Zones de couverture (wilayas)
              </label>
              <p className="text-sm text-gray-500 mb-4">
                Indiquez les wilayas où vous proposez vos produits et services.
              </p>
              <SupplierWilayaSelector
                coversAllWilayas={profileForm.coversAllWilayas}
                selectedCodes={profileForm.wilayas}
                onCoversAllChange={(value) =>
                  setProfileForm((prev) => ({
                    ...prev,
                    coversAllWilayas: value,
                    wilayas: value ? [] : prev.wilayas,
                  }))
                }
                onSelectedCodesChange={(codes) =>
                  setProfileForm((prev) => ({ ...prev, wilayas: codes }))
                }
              />
            </div>
            <div className="md:col-span-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                <FileText className="w-4 h-4 text-violet-600" />
                Activer la facturation
              </label>
              <div
                className={`rounded-2xl border-2 p-4 sm:p-5 transition-colors ${
                  profileForm.usesFacturation
                    ? "border-violet-300 bg-violet-50"
                    : "border-gray-200 bg-white"
                }`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <label className="flex items-center gap-2 text-sm font-semibold text-gray-900 mb-1">
                      <FileText className="w-4 h-4 text-violet-700" />
                      Facturation
                    </label>
                    <p className="text-sm text-gray-600">
                      Activez cette option pour indiquer aux laboratoires que vous proposez la
                      facturation. Elle s&apos;affiche sur votre page publique et sur chacun de
                      vos produits, machines et services.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={profileForm.usesFacturation}
                    disabled={isSavingFacturation}
                    onClick={() => void handleToggleFacturation()}
                    className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                      profileForm.usesFacturation ? "bg-violet-600" : "bg-gray-300"
                    }`}
                  >
                    <span
                      className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                        profileForm.usesFacturation ? "translate-x-7" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
                {profileForm.usesFacturation ? (
                  <p className="mt-3 text-xs font-semibold text-violet-800">
                    Visible pour les laboratoires : « Propose la facturation »
                  </p>
                ) : null}
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                Délais &amp; infos de livraison
              </label>
              <p className="text-sm text-gray-500 mb-4">
                Cliquez sur « Ajouter une note », choisissez une wilaya puis écrivez la note.
                Vos notes s&apos;affichent sur la page de chacun de vos produits, machines et
                services.
              </p>
              <SupplierDeliveryEditor
                deliveryNoteAll={profileForm.deliveryNoteAll}
                onDeliveryNoteAllChange={(value) =>
                  setProfileForm((prev) => ({ ...prev, deliveryNoteAll: value }))
                }
              />
            </div>
             <div className="md:col-span-2">
               <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
                 <CreditCard className="w-4 h-4 text-green-600" />
                 Méthodes de paiement
               </label>
               <div className="space-y-3">
                 <label className="flex items-center gap-3 p-4 border-2 border-gray-300 rounded-xl cursor-pointer hover:bg-gray-50 transition-all">
                   <input
                     type="checkbox"
                     checked={profileForm.methode_payment.includes("cash")}
                     onChange={() => handlePaymentMethodChange("cash")}
                     className="w-5 h-5 text-green-600 border-gray-300 rounded focus:ring-green-500"
                   />
                   <span className="text-gray-700 font-medium">Cash</span>
                 </label>
                 <div>
                   <label className="flex items-center gap-3 p-4 border-2 border-gray-300 rounded-xl cursor-pointer hover:bg-gray-50 transition-all">
                     <input
                       type="checkbox"
                       checked={profileForm.methode_payment.includes("by post")}
                       onChange={() => handlePaymentMethodChange("by post")}
                       className="w-5 h-5 text-green-600 border-gray-300 rounded focus:ring-green-500"
                     />
                     <span className="text-gray-700 font-medium">Par Poste</span>
                   </label>
                   {profileForm.methode_payment.includes("by post") && (
                     <div className="mt-3 ml-8">
                       <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                         <CreditCard className="w-4 h-4 text-green-600" />
                         Numéro RIP Post
                         <span className="text-red-500">*</span>
                       </label>
                       <input
                         type="text"
                         name="rip_post"
                         value={profileForm.rip_post}
                         onChange={handleProfileChange}
                         placeholder="Entrez votre numéro RIP Post"
                         required
                         className={`w-full px-4 py-3 border-2 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all ${
                           profileForm.rip_post.trim()
                             ? "border-gray-300"
                             : "border-red-300 focus:border-red-500 focus:ring-red-500"
                         }`}
                       />
                       {!profileForm.rip_post.trim() && (
                         <p className="text-red-500 text-xs mt-1">Veuillez renseigner votre numéro RIP Post</p>
                       )}
                     </div>
                   )}
                 </div>
                 <div>
                   <label className="flex items-center gap-3 p-4 border-2 border-gray-300 rounded-xl cursor-pointer hover:bg-gray-50 transition-all">
                     <input
                       type="checkbox"
                       checked={profileForm.methode_payment.includes("bank")}
                       onChange={() => handlePaymentMethodChange("bank")}
                       className="w-5 h-5 text-green-600 border-gray-300 rounded focus:ring-green-500"
                     />
                     <span className="text-gray-700 font-medium">Banque</span>
                   </label>
                   {profileForm.methode_payment.includes("bank") && (
                     <div className="mt-3 ml-8">
                       <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
                         <CreditCard className="w-4 h-4 text-green-600" />
                         Numéro RIP Bank
                         <span className="text-red-500">*</span>
                       </label>
                       <input
                         type="text"
                         name="rip_bank"
                         value={profileForm.rip_bank}
                         onChange={handleProfileChange}
                         placeholder="Entrez votre numéro RIP Bank"
                         required
                         className={`w-full px-4 py-3 border-2 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all ${
                           profileForm.rip_bank.trim()
                             ? "border-gray-300"
                             : "border-red-300 focus:border-red-500 focus:ring-red-500"
                         }`}
                       />
                       {!profileForm.rip_bank.trim() && (
                         <p className="text-red-500 text-xs mt-1">Veuillez renseigner votre numéro RIP Bank</p>
                       )}
                     </div>
                   )}
                 </div>
               </div>
             </div>
          </div>
          <div className="flex justify-end pt-4 border-t border-gray-200">
            <button
              type="submit"
              disabled={isUpdating}
              className="px-8 py-3 bg-gradient-to-r from-green-700 to-emerald-800 text-white rounded-xl font-semibold hover:from-green-800 hover:to-emerald-900 transition-all transform hover:scale-105 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none flex items-center gap-2"
            >
              {isUpdating ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Mise à jour...</span>
                </>
              ) : (
                <>
                  <Save className="w-5 h-5" />
                  <span>Enregistrer les modifications</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
      ) : null}

      {activeSection === "sou-admins" && showSouAdmins ? (
        <div>
          <SupplierSouAdminsSection />
        </div>
      ) : null}

      {/* Password Update Form */}
      {activeSection === "password" ? (
      <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-6 sm:p-8">
        <h3 className="text-xl font-bold text-gray-900 mb-6 flex items-center gap-2">
          <Lock className="w-6 h-6 text-green-600" />
          Changer le mot de passe
        </h3>
        <form onSubmit={handlePasswordSubmit} className="space-y-6">
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
              <Lock className="w-4 h-4 text-green-600" />
              Mot de passe actuel
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                name="currentPassword"
                value={passwordForm.currentPassword}
                onChange={handlePasswordChange}
                required
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
              <Lock className="w-4 h-4 text-green-600" />
              Nouveau mot de passe
            </label>
            <input
              type={showPassword ? "text" : "password"}
              name="newPassword"
              value={passwordForm.newPassword}
              onChange={handlePasswordChange}
              required
              minLength={6}
              className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
            />
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
              <Lock className="w-4 h-4 text-green-600" />
              Confirmer le nouveau mot de passe
            </label>
            <input
              type={showPassword ? "text" : "password"}
              name="confirmPassword"
              value={passwordForm.confirmPassword}
              onChange={handlePasswordChange}
              required
              minLength={6}
              className="w-full px-4 py-3 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
            />
          </div>
          <div className="flex justify-end pt-4 border-t border-gray-200">
            <button
              type="submit"
              disabled={isUpdatingPassword}
              className="px-8 py-3 bg-gradient-to-r from-green-700 to-emerald-800 text-white rounded-xl font-semibold hover:from-green-800 hover:to-emerald-900 transition-all transform hover:scale-105 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none flex items-center gap-2"
            >
              {isUpdatingPassword ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Mise à jour...</span>
                </>
              ) : (
                <>
                  <Lock className="w-5 h-5" />
                  <span>Changer le mot de passe</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
      ) : null}
    </div>
  );
}
