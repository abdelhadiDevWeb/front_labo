"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  FlaskConical,
  User,
  Mail,
  Phone,
  MapPin,
  Edit2,
  Save,
  X,
  Lock,
  Shield,
  Monitor,
  Smartphone,
  Tablet,
  CheckCircle,
  AlertCircle,
  Eye,
  EyeOff,
  Heart,
  Building2,
  Camera,
  Loader2,
  Upload,
} from "lucide-react";
import {
  checkAuthSession,
  getProfile,
  updateProfile,
  updatePassword,
  getDevices,
  uploadClientProfileImage,
  Device,
} from "@/lib/api";
import { validateStrongPassword } from "@/lib/password-validation";
import { performLogout } from "@/lib/perform-logout";
import BackButton from "@/components/BackButton";
import { getMediaUrl } from "@/lib/media-url";

export default function ProfilePage() {
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"profile" | "password" | "security">("profile");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [devices, setDevices] = useState<Device[]>([]);
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const [userData, setUserData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    address: "",
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  useEffect(() => {
    const verify = async () => {
      const ok = await checkAuthSession();
      if (!ok) {
        router.push("/login");
        return;
      }
      setIsAuthenticated(true);
      loadUserData();
      loadDevices();
    };
    verify();
  }, [router]);

  const loadUserData = async () => {
    setIsLoading(true);
    const result = await getProfile();
    if (result.success && result.data) {
      setUserData({
        firstName: result.data.firstName,
        lastName: result.data.lastName,
        email: result.data.email,
        phone: result.data.phone || "",
        address: result.data.address || "",
      });
      setProfileImage(
        result.data.profileImage ? getMediaUrl(result.data.profileImage) : null
      );
    }
    setIsLoading(false);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMessage("Seules les images sont acceptées");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage("L'image ne doit pas dépasser 5 Mo");
      return;
    }
    setSelectedImage(file);
    setImagePreview(URL.createObjectURL(file));
    setErrorMessage("");
  };

  const handleImageUpload = async () => {
    if (!selectedImage) return;
    setIsUploadingImage(true);
    setErrorMessage("");
    setSuccessMessage("");
    const result = await uploadClientProfileImage(selectedImage);
    if (result.success && result.data?.image) {
      setProfileImage(getMediaUrl(result.data.image));
      setSelectedImage(null);
      setImagePreview(null);
      setSuccessMessage("Photo de profil mise à jour");
      window.dispatchEvent(new CustomEvent("profileImageUpdated"));
      setTimeout(() => setSuccessMessage(""), 3000);
    } else {
      setErrorMessage(result.message || "Échec de l'upload de la photo");
    }
    setIsUploadingImage(false);
  };

  const loadDevices = async () => {
    const result = await getDevices();
    if (result.success && result.data) {
      setDevices(result.data.devices || []);
    }
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setErrorMessage("");
    setSuccessMessage("");

    const result = await updateProfile({
      firstName: userData.firstName,
      lastName: userData.lastName,
      phone: userData.phone,
      address: userData.address,
    });

    if (result.success) {
      setSuccessMessage("Profil mis à jour avec succès!");
      setIsEditing(false);
      setTimeout(() => setSuccessMessage(""), 3000);
    } else {
      setErrorMessage(result.message || "Erreur lors de la mise à jour");
    }
    setIsSaving(false);
  };

  const handleUpdatePassword = async () => {
    setIsSaving(true);
    setErrorMessage("");
    setSuccessMessage("");

    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setErrorMessage("Les mots de passe ne correspondent pas");
      setIsSaving(false);
      return;
    }

    const passwordError = validateStrongPassword(passwordData.newPassword);
    if (passwordError) {
      setErrorMessage(passwordError);
      setIsSaving(false);
      return;
    }

    const result = await updatePassword({
      currentPassword: passwordData.currentPassword,
      newPassword: passwordData.newPassword,
    });

    if (result.success) {
      setSuccessMessage("Mot de passe mis à jour avec succès!");
      setPasswordData({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setTimeout(() => setSuccessMessage(""), 3000);
    } else {
      setErrorMessage(result.message || "Erreur lors de la mise à jour du mot de passe");
    }
    setIsSaving(false);
  };

  const handleLogout = () => {
    void performLogout(router, { clearCart: true, redirectTo: "/home" });
  };

  const getDeviceIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case "mobile":
        return <Smartphone className="w-5 h-5" />;
      case "tablet":
        return <Tablet className="w-5 h-5" />;
      default:
        return <Monitor className="w-5 h-5" />;
    }
  };

  if (!isAuthenticated || isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-cyan-50 flex items-center justify-center">
        <div className="animate-pulse text-blue-600">
          <FlaskConical className="w-12 h-12" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-cyan-50">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-12">
        {/* Header */}
        <div className="mb-6 sm:mb-8 animate-fade-in-up">
          <BackButton
            fallbackHref="/home"
            className="inline-flex items-center gap-2 text-sm sm:text-base text-gray-600 hover:text-blue-600 transition-colors mb-3 sm:mb-4 group"
            iconClassName="w-5 h-5 group-hover:-translate-x-1 transition-transform"
            label={<span>Retour</span>}
          />
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 shadow-lg">
              {profileImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profileImage}
                  alt=""
                  className="h-full w-full object-cover"
                  onError={() => setProfileImage(null)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <User className="w-7 h-7 sm:w-8 sm:h-8 text-white" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Mon Profil</h1>
              <p className="text-sm sm:text-base text-gray-600">Gérez vos informations personnelles et votre sécurité</p>
            </div>
          </div>
        </div>

        {/* Quick links */}
        <div className="mb-5 grid grid-cols-2 gap-3 md:hidden">
          <Link
            href="/favorable"
            className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white/90 p-3 shadow-sm active:scale-[0.98] transition-transform"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <Heart className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-gray-900">Mes favoris</span>
          </Link>
          <Link
            href="/suppliers"
            className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white/90 p-3 shadow-sm active:scale-[0.98] transition-transform"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
              <Building2 className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-gray-900">Fournisseurs</span>
          </Link>
        </div>

        {/* Tabs */}
        <div className="mb-6 animate-fade-in-up animation-delay-100">
          <div className="flex gap-2 bg-white/80 backdrop-blur-md rounded-xl p-1 shadow-lg border border-gray-200">
            <button
              onClick={() => setActiveTab("profile")}
              className={`flex-1 px-2 py-2 sm:px-4 sm:py-3 text-xs sm:text-base rounded-lg font-medium transition-all duration-300 ${
                activeTab === "profile"
                  ? "bg-blue-600 text-white shadow-md sm:scale-105"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2">
                <User className="w-4 h-4" />
                <span>Profil</span>
              </div>
            </button>
            <button
              onClick={() => setActiveTab("password")}
              className={`flex-1 px-2 py-2 sm:px-4 sm:py-3 text-xs sm:text-base rounded-lg font-medium transition-all duration-300 ${
                activeTab === "password"
                  ? "bg-blue-600 text-white shadow-md sm:scale-105"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2">
                <Lock className="w-4 h-4" />
                <span>Mot de passe</span>
              </div>
            </button>
            <button
              onClick={() => setActiveTab("security")}
              className={`flex-1 px-2 py-2 sm:px-4 sm:py-3 text-xs sm:text-base rounded-lg font-medium transition-all duration-300 ${
                activeTab === "security"
                  ? "bg-blue-600 text-white shadow-md sm:scale-105"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2">
                <Shield className="w-4 h-4" />
                <span>Sécurité</span>
              </div>
            </button>
          </div>
        </div>

        {/* Messages */}
        {successMessage && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-xl flex items-start gap-3 animate-fade-in-up animation-delay-200">
            <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-green-700">{successMessage}</p>
          </div>
        )}

        {errorMessage && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 animate-fade-in-up animation-delay-200">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-red-700">{errorMessage}</p>
          </div>
        )}

        {/* Profile Tab */}
        {activeTab === "profile" && (
          <div className="bg-white/80 backdrop-blur-md rounded-2xl shadow-lg sm:shadow-2xl p-4 sm:p-8 border border-gray-200 animate-fade-in-up animation-delay-300">
            <div className="mb-8 flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-cyan-50 p-5">
              <div className="relative">
                <div className="h-28 w-28 overflow-hidden rounded-full border-4 border-white shadow-lg bg-gradient-to-br from-blue-600 to-cyan-500">
                  {imagePreview || profileImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={imagePreview || profileImage || ""}
                      alt="Photo de profil"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <User className="h-12 w-12 text-white" />
                    </div>
                  )}
                </div>
                <label className="absolute bottom-0 right-0 cursor-pointer rounded-full bg-white p-2.5 shadow-md hover:bg-gray-50">
                  <Camera className="h-4 w-4 text-blue-600" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageSelect}
                  />
                </label>
              </div>
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <h3 className="text-lg font-bold text-gray-900">
                  {userData.firstName} {userData.lastName}
                </h3>
                <p className="text-sm text-gray-600">
                  Photo visible pour les fournisseurs et l&apos;administration
                </p>
                {selectedImage ? (
                  <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <span className="rounded-full bg-white px-3 py-1 text-xs text-gray-700 border border-gray-200">
                      {selectedImage.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleImageUpload()}
                      disabled={isUploadingImage}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isUploadingImage ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Enregistrer la photo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedImage(null);
                        setImagePreview(null);
                      }}
                      className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">
                    Cliquez sur l&apos;icône caméra pour choisir une image (max 5 Mo)
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Informations personnelles</h2>
              {!isEditing ? (
                <button
                  onClick={() => setIsEditing(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition-all transform hover:scale-105"
                >
                  <Edit2 className="w-4 h-4" />
                  Modifier
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setIsEditing(false);
                      loadUserData();
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-gray-200 text-gray-700 rounded-xl font-medium hover:bg-gray-300 transition-all"
                  >
                    <X className="w-4 h-4" />
                    Annuler
                  </button>
                  <button
                    onClick={handleSaveProfile}
                    disabled={isSaving}
                    className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-all transform hover:scale-105 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {isSaving ? "Enregistrement..." : "Enregistrer"}
                  </button>
                </div>
              )}
            </div>

            <div className="grid md:grid-cols-2 gap-4 sm:gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Prénom</label>
                {isEditing ? (
                  <input
                    type="text"
                    value={userData.firstName}
                    onChange={(e) => setUserData({ ...userData, firstName: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                  />
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 rounded-xl">
                    <User className="w-5 h-5 text-gray-400" />
                    <span className="text-gray-900">{userData.firstName}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Nom</label>
                {isEditing ? (
                  <input
                    type="text"
                    value={userData.lastName}
                    onChange={(e) => setUserData({ ...userData, lastName: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                  />
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 rounded-xl">
                    <User className="w-5 h-5 text-gray-400" />
                    <span className="text-gray-900">{userData.lastName}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Email</label>
                <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 rounded-xl">
                  <Mail className="w-5 h-5 text-gray-400 shrink-0" />
                  <span className="text-gray-900 min-w-0 break-all">{userData.email}</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">L'email ne peut pas être modifié</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Téléphone</label>
                {isEditing ? (
                  <input
                    type="tel"
                    value={userData.phone}
                    onChange={(e) => setUserData({ ...userData, phone: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                  />
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 rounded-xl">
                    <Phone className="w-5 h-5 text-gray-400" />
                    <span className="text-gray-900">{userData.phone || "Non renseigné"}</span>
                  </div>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-2">Adresse</label>
                {isEditing ? (
                  <textarea
                    value={userData.address}
                    onChange={(e) => setUserData({ ...userData, address: e.target.value })}
                    rows={3}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none transition-all"
                  />
                ) : (
                  <div className="flex items-start gap-3 px-4 py-3 bg-gray-50 rounded-xl">
                    <MapPin className="w-5 h-5 text-gray-400 mt-1" />
                    <span className="text-gray-900">{userData.address || "Non renseigné"}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Password Tab */}
        {activeTab === "password" && (
          <div className="bg-white/80 backdrop-blur-md rounded-2xl shadow-lg sm:shadow-2xl p-4 sm:p-8 border border-gray-200 animate-fade-in-up animation-delay-300">
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-6">Changer le mot de passe</h2>

            <div className="space-y-6 max-w-2xl">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Mot de passe actuel</label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? "text" : "password"}
                    value={passwordData.currentPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showCurrentPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Nouveau mot de passe</label>
                <div className="relative">
                  <input
                    type={showNewPassword ? "text" : "password"}
                    value={passwordData.newPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showNewPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1">Minimum 8 caractères</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Confirmer le nouveau mot de passe</label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={passwordData.confirmPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <button
                onClick={handleUpdatePassword}
                disabled={isSaving}
                className="w-full px-6 py-3 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition-all transform hover:scale-105 disabled:opacity-50 disabled:transform-none"
              >
                {isSaving ? "Mise à jour..." : "Mettre à jour le mot de passe"}
              </button>
            </div>
          </div>
        )}

        {/* Security Tab */}
        {activeTab === "security" && (
          <div className="bg-white/80 backdrop-blur-md rounded-2xl shadow-lg sm:shadow-2xl p-4 sm:p-8 border border-gray-200 animate-fade-in-up animation-delay-300">
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-6">Appareils connectés</h2>

            <div className="space-y-4">
              {devices.map((device, index) => (
                <div
                  key={device.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 bg-gray-50 rounded-xl border border-gray-200 hover:border-blue-300 transition-all animate-fade-in-up"
                  style={{ animationDelay: `${index * 100}ms` }}
                >
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    <div className="w-12 h-12 shrink-0 bg-blue-100 rounded-xl flex items-center justify-center text-blue-600">
                      {getDeviceIcon(device.type)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-gray-900">{device.name}</h3>
                      <p className="text-sm text-gray-600">
                        Dernière connexion: {new Date(device.lastActive).toLocaleString("fr-FR")}
                      </p>
                    </div>
                  </div>
                  {device.current && (
                    <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">
                      Appareil actuel
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-8 pt-6 border-t border-gray-200">
              <button
                onClick={handleLogout}
                className="w-full px-6 py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition-all transform hover:scale-105"
              >
                Déconnexion
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
