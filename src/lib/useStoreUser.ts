"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";

/** After sign-in, create (or refresh) this person's row in the users table. */
export function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useUser();
  const storeUser = useMutation(api.users.store);

  useEffect(() => {
    if (!isAuthenticated) return;
    storeUser().catch((error) => console.error("Could not save user", error));
  }, [isAuthenticated, storeUser, user?.id]);
}
