import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
    collection,
    addDoc,
    doc,
    setDoc,
    getDoc,
    updateDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

document.addEventListener("DOMContentLoaded", () => {

    // Turns raw Firebase error codes into messages that actually tell the
    // person (or you, while testing) what to do next.
    function friendlyFirebaseError(err) {
        const code = err && err.code ? err.code : "";
        switch (code) {
            case "auth/email-already-in-use":
                return "This email is already registered. Please log in instead.";
            case "auth/invalid-email":
                return "That email address doesn't look valid. Please check it and try again.";
            case "auth/weak-password":
                return "Password is too weak — please use at least 6 characters.";
            case "auth/wrong-password":
            case "auth/invalid-credential":
                return "Incorrect email or password. Please try again.";
            case "auth/user-not-found":
                return "No account found with that email. Please sign up first.";
            case "auth/too-many-requests":
                return "Too many attempts. Please wait a moment and try again.";
            case "auth/network-request-failed":
                return "Network error — please check your internet connection.";
            case "permission-denied":
                return "Firestore permission denied. Your Firestore Security Rules haven't been published yet (or the database hasn't been created) — see firestore.rules and publish it in Firebase Console → Firestore Database → Rules.";
            case "unavailable":
                return "Could not reach Firestore right now. Please check your internet connection and try again.";
            default:
                return err && err.message ? err.message : "Something went wrong. Please try again.";
        }
    }

    function fetchRegionFromCoordinates(lat, lon, targetAddressField, optionalRegionField) {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`;
        fetch(url)
            .then(res => res.json())
            .then(data => {
                if (data && data.address) {
                    const state = data.address.state || "Karnataka";
                    localStorage.setItem("active_user_region", state);
                    if (optionalRegionField) optionalRegionField.value = state;
                    const city = data.address.city || data.address.town || data.address.suburb || "";
                    targetAddressField.value = `${city}, ${state}, India`;
                }
            })
            .catch(() => {
                const fallbackState = "Karnataka";
                localStorage.setItem("active_user_region", fallbackState);
                if (optionalRegionField) optionalRegionField.value = fallbackState;
            });
    }

    async function saveUserProfile(uid, data) {
        await setDoc(doc(window.firebaseDb, "users", uid), data, { merge: true });
    }

    // Writes one record per login/signup event to a "loginLogs" collection,
    // and stamps the user's profile doc with lastLoginAt.
    async function logAuthEvent(uid, email, eventType) {
        try {
            await addDoc(collection(window.firebaseDb, "loginLogs"), {
                uid,
                email,
                eventType,          // "signup" or "login"
                userAgent: navigator.userAgent,
                timestamp: serverTimestamp()
            });
            await setDoc(
                doc(window.firebaseDb, "users", uid),
                { lastLoginAt: serverTimestamp() },
                { merge: true }
            );
        } catch (err) {
            console.warn("Could not log auth event:", err.message);
        }
    }

    onAuthStateChanged(window.firebaseAuth, (user) => {
        window.firebaseUser = user || null;
    });

    /* ---------------- CART <-> FIRESTORE SYNC ---------------- */

    window.saveCartToFirestore = async function (items) {
        const uid = localStorage.getItem("active_user_uid");
        if (!uid) return;
        try {
            await setDoc(
                doc(window.firebaseDb, "carts", uid),
                { items, updatedAt: serverTimestamp() },
                { merge: true }
            );
        } catch (err) {
            console.warn("Could not sync cart to Firestore:", err.message);
        }
    };

    window.syncCartWithFirestore = async function (uid) {
        if (!uid) return;
        try {
            const cartRef = doc(window.firebaseDb, "carts", uid);
            const snap = await getDoc(cartRef);
            const localCart = JSON.parse(localStorage.getItem("global_basket_array") || "[]");
            let mergedCart = localCart;

            if (snap.exists() && Array.isArray(snap.data().items)) {
                mergedCart = [...snap.data().items, ...localCart];
            }

            localStorage.setItem("global_basket_array", JSON.stringify(mergedCart));
            await setDoc(cartRef, { items: mergedCart, updatedAt: serverTimestamp() }, { merge: true });

            if (typeof window.addItemToCartData === "function") window.addItemToCartData();
            if (typeof window.refreshCartUI === "function") window.refreshCartUI();
        } catch (err) {
            console.warn("Cart sync failed:", err.message);
        }
    };

    const knownUid = localStorage.getItem("active_user_uid");
    if (knownUid) {
        window.syncCartWithFirestore(knownUid);
    }

    const signupLocationBtn = document.getElementById("signupLocationBtn");
    const signupAddressInput = document.getElementById("signup-address");

    if (signupLocationBtn && signupAddressInput) {
        signupLocationBtn.addEventListener("click", () => {
            if (navigator.geolocation) {
                signupLocationBtn.innerText = "⏳...";
                navigator.geolocation.getCurrentPosition(
                    (pos) => {
                        fetchRegionFromCoordinates(pos.coords.latitude, pos.coords.longitude, signupAddressInput, null);
                        signupLocationBtn.innerText = "✅";
                    },
                    (err) => { alert("GPS tracking unavailable: " + err.message); signupLocationBtn.innerText = "📍"; }
                );
            } else {
                alert("Geolocation is not supported by your browser.");
            }
        });
    }

    /* ---------------- SIGNUP ---------------- */
    const standardSignupForm = document.getElementById("signupForm");
    if (standardSignupForm) {
        standardSignupForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const fullName = document.getElementById("fullName").value;
            const email = document.getElementById("signup-email").value;
            const phone = document.getElementById("signup-phone").value;
            const password = document.getElementById("signup-password").value;
            const address = signupAddressInput.value;
            const region = localStorage.getItem("active_user_region") || "Karnataka";

            const submitBtn = standardSignupForm.querySelector("button[type='submit']");
            const originalBtnText = submitBtn ? submitBtn.innerText : "";
            if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = "Creating account..."; }

            try {
                const cred = await createUserWithEmailAndPassword(window.firebaseAuth, email, password);
                const uid = cred.user.uid;

                localStorage.setItem("active_user_uid", uid);
                localStorage.setItem("active_user_name", fullName);
                localStorage.setItem("active_user_email", email);
                localStorage.setItem("active_user_phone", phone);
                localStorage.setItem("active_user_address", address);
                localStorage.setItem("active_user_region", region);

                // The account itself is already created at this point. Saving
                // the profile to Firestore is important but shouldn't block
                // the user or look like the whole signup failed if it hiccups
                // (e.g. security rules not published yet).
                try {
                    await saveUserProfile(uid, {
                        fullName,
                        email,
                        phone,
                        address,
                        region,
                        createdAt: serverTimestamp()
                    });
                } catch (profileErr) {
                    console.warn("Could not save profile to Firestore:", profileErr.message);
                    alert(
                        "Your account was created, but we couldn't save your profile details yet: " +
                        friendlyFirebaseError(profileErr) +
                        "\n\nYou can re-save it anytime from your Profile page once this is fixed."
                    );
                }

                // Store a record of this signup event in Firestore (best-effort).
                await logAuthEvent(uid, email, "signup");

                // Carry over any guest cart into this brand-new account (best-effort).
                await window.syncCartWithFirestore(uid);

                window.location.href = "shop.html";
            } catch (err) {
                alert("Registration Failed: " + friendlyFirebaseError(err));
                if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = originalBtnText; }
            }
        });
    }

    /* ---------------- LOGIN ---------------- */
    const standardLoginForm = document.getElementById("loginForm");
    if (standardLoginForm) {
        standardLoginForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("email").value;
            const password = document.getElementById("password").value;

            const submitBtn = document.getElementById("loginSubmitBtn");
            const originalBtnText = submitBtn ? submitBtn.innerText : "";
            if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = "Verifying..."; }

            try {
                const cred = await signInWithEmailAndPassword(window.firebaseAuth, email, password);
                const uid = cred.user.uid;
                localStorage.setItem("active_user_uid", uid);
                localStorage.setItem("active_user_email", email);

                try {
                    const snap = await getDoc(doc(window.firebaseDb, "users", uid));
                    if (snap.exists()) {
                        const profile = snap.data();
                        if (profile.fullName) localStorage.setItem("active_user_name", profile.fullName);
                        if (profile.phone) localStorage.setItem("active_user_phone", profile.phone);
                        if (profile.address) localStorage.setItem("active_user_address", profile.address);
                        if (profile.region) localStorage.setItem("active_user_region", profile.region);
                    } else if (!localStorage.getItem("active_user_name")) {
                        localStorage.setItem("active_user_name", email.split('@')[0]);
                    }
                } catch (readErr) {
                    console.warn("Could not load profile from Firestore:", readErr.message);
                }

                // Store a record of this login event in Firestore.
                await logAuthEvent(uid, email, "login");

                // Merge any guest-session cart into this account's cloud cart.
                await window.syncCartWithFirestore(uid);

                window.location.href = "shop.html";
            } catch (err) {
                alert("Login Failed: " + friendlyFirebaseError(err));
                if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = originalBtnText; }
            }
        });
    }

    /* ---------------- CHECKOUT ---------------- */
    const checkoutFinalForm = document.getElementById("checkoutFinalForm");
    if (checkoutFinalForm) {
        checkoutFinalForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const code = document.getElementById("countryCodeSelector").value;
            const phone = document.getElementById("custPhone").value;
            const customerName = document.getElementById("custName").value;
            const address = document.getElementById("custAddress").value;
            const email = localStorage.getItem("active_user_email") || "guest@domain.com";
            const uid = localStorage.getItem("active_user_uid") || (window.firebaseUser ? window.firebaseUser.uid : null);

            const items = JSON.parse(localStorage.getItem("global_basket_array") || "[]");
            const grandTotal = document.getElementById("cartGrandTotalAmount").innerText;

            if (items.length === 0) {
                alert("Your checkout cart is empty!");
                return;
            }

            const submitBtn = checkoutFinalForm.querySelector("button[type='submit']");
            const originalBtnText = submitBtn ? submitBtn.innerText : "";
            if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = "Placing order..."; }

            try {
                const docRef = await addDoc(collection(window.firebaseDb, "orders"), {
                    uid: uid || null,
                    customerName,
                    email,
                    phone: `${code} ${phone}`,
                    address,
                    items,
                    grandTotal,
                    paymentMethod: window.selectedPaymentMode || 'Cash on Delivery',
                    createdAt: serverTimestamp()
                });

                alert(`🎉 Order saved to Cloud Firestore! Reference ID: ${docRef.id}`);
                localStorage.removeItem("global_basket_array");

                // Clear the cloud cart too, now that the order has been placed.
                if (uid) {
                    try {
                        await setDoc(doc(window.firebaseDb, "carts", uid), { items: [], updatedAt: serverTimestamp() }, { merge: true });
                    } catch (clearErr) {
                        console.warn("Could not clear cloud cart:", clearErr.message);
                    }
                }

                window.location.href = "index.html";
            } catch (err) {
                alert("Order Failed: " + friendlyFirebaseError(err));
                if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = originalBtnText; }
            }
        });
    }

    /* ---------------- PROFILE ---------------- */
    const profileForm = document.getElementById("profileUpdateForm");
    if (profileForm) {
        const nameIn = document.getElementById("profileFullName");
        const emailIn = document.getElementById("profileEmailAddress");
        const phoneIn = document.getElementById("profileMobileNumber");
        const regionIn = document.getElementById("profileRegion");
        const addressIn = document.getElementById("profileAddress");
        const editToggle = document.getElementById("editToggleButton");
        const locationBtn = document.getElementById("getCurrentLocationBtn");
        const inputs = document.querySelectorAll("#profileUpdateForm input:not(#profileRegion), #profileUpdateForm textarea");

        if (localStorage.getItem("active_user_name")) nameIn.value = localStorage.getItem("active_user_name");
        if (localStorage.getItem("active_user_email")) emailIn.value = localStorage.getItem("active_user_email");
        if (localStorage.getItem("active_user_phone")) phoneIn.value = localStorage.getItem("active_user_phone");
        if (localStorage.getItem("active_user_address")) addressIn.value = localStorage.getItem("active_user_address");
        if (localStorage.getItem("active_user_region")) regionIn.value = localStorage.getItem("active_user_region");

        const uid = localStorage.getItem("active_user_uid");
        if (uid) {
            getDoc(doc(window.firebaseDb, "users", uid)).then((snap) => {
                if (snap.exists()) {
                    const profile = snap.data();
                    if (profile.fullName) nameIn.value = profile.fullName;
                    if (profile.email) emailIn.value = profile.email;
                    if (profile.phone) phoneIn.value = profile.phone;
                    if (profile.address) addressIn.value = profile.address;
                    if (profile.region) regionIn.value = profile.region;
                }
                checkProfileComplete();
            }).catch((err) => {
                console.warn("Could not load profile from Firestore:", err.message);
                checkProfileComplete();
            });
        } else {
            checkProfileComplete();
        }

        function checkProfileComplete() {
            if (!nameIn.value || !emailIn.value || !phoneIn.value || !addressIn.value) {
                alert("Please complete missing details for accurate logistics dispatching.");
                if (editToggle) { editToggle.innerText = "✅ Editing Profile Active"; }
                if (locationBtn) locationBtn.disabled = false;
                inputs.forEach(input => input.removeAttribute("readonly"));
            }
        }

        if (locationBtn) {
            locationBtn.addEventListener("click", () => {
                if (navigator.geolocation) {
                    locationBtn.innerText = "⏳...";
                    navigator.geolocation.getCurrentPosition((pos) => {
                        fetchRegionFromCoordinates(pos.coords.latitude, pos.coords.longitude, addressIn, regionIn);
                        locationBtn.innerText = "✅";
                    });
                }
            });
        }

        let syncTimer = null;
        function syncFieldToFirestore(field, value) {
            localStorage.setItem(field, value);
            if (!uid) return;
            clearTimeout(syncTimer);
            syncTimer = setTimeout(() => {
                const fieldMap = {
                    active_user_name: "fullName",
                    active_user_email: "email",
                    active_user_phone: "phone",
                    active_user_address: "address",
                    active_user_region: "region"
                };
                const firestoreKey = fieldMap[field];
                if (firestoreKey) {
                    updateDoc(doc(window.firebaseDb, "users", uid), { [firestoreKey]: value })
                        .catch((err) => console.warn("Profile sync failed:", err.message));
                }
            }, 600);
        }

        nameIn.addEventListener("input", () => syncFieldToFirestore("active_user_name", nameIn.value));
        emailIn.addEventListener("input", () => syncFieldToFirestore("active_user_email", emailIn.value));
        phoneIn.addEventListener("input", () => syncFieldToFirestore("active_user_phone", phoneIn.value));
        addressIn.addEventListener("input", () => syncFieldToFirestore("active_user_address", addressIn.value));
    }

    window.addItemToCartData = function () {
        const badge = document.getElementById("cartCount");
        if (badge) {
            let activeBasket = JSON.parse(localStorage.getItem("global_basket_array") || "[]");
            badge.innerText = activeBasket.length;
        }
    };
    window.addItemToCartData();
});